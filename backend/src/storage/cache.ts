import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";

export interface KeyValueCache {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
}

export class MemoryCache implements KeyValueCache {
  private readonly items = new Map<string, { value: unknown; until: number }>();

  constructor(private readonly maxItems = 5_000) {}

  async get<T>(key: string): Promise<T | null> {
    const item = this.items.get(key);
    if (!item) return null;
    if (item.until < Date.now()) {
      this.items.delete(key);
      return null;
    }
    return item.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    if (this.items.size >= this.maxItems) {
      const oldest = this.items.keys().next().value;
      if (oldest !== undefined) this.items.delete(oldest);
    }
    this.items.set(key, { value, until: Date.now() + ttlSeconds * 1000 });
  }
}

/** DynamoDB-backed cache. Table: partition key `pk` (string), TTL attribute `ttl`. */
export class DynamoCache implements KeyValueCache {
  private readonly doc: DynamoDBDocumentClient;

  constructor(
    private readonly table: string,
    client = new DynamoDBClient({}),
  ) {
    this.doc = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }

  async get<T>(key: string): Promise<T | null> {
    const res = await this.doc.send(new GetCommand({ TableName: this.table, Key: { pk: key } }));
    const item = res.Item;
    if (!item || (typeof item.ttl === "number" && item.ttl * 1000 < Date.now())) return null;
    return JSON.parse(item.value as string) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.table,
        Item: { pk: key, value: JSON.stringify(value), ttl: Math.floor(Date.now() / 1000) + ttlSeconds },
      }),
    );
  }
}

/** A fast in-process layer in front of a slower shared cache. */
export class TieredCache implements KeyValueCache {
  constructor(
    private readonly near: KeyValueCache,
    private readonly far: KeyValueCache,
    private readonly nearTtlSeconds = 300,
  ) {}

  async get<T>(key: string): Promise<T | null> {
    const hit = await this.near.get<T>(key);
    if (hit !== null) return hit;
    const value = await this.far.get<T>(key);
    if (value !== null) await this.near.set(key, value, this.nearTtlSeconds);
    return value;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await Promise.all([
      this.near.set(key, value, Math.min(ttlSeconds, this.nearTtlSeconds)),
      this.far.set(key, value, ttlSeconds),
    ]);
  }
}
