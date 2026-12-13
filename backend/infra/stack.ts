import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  Stack,
  type StackProps,
  aws_cloudfront as cloudfront,
  aws_cloudfront_origins as origins,
  aws_cloudwatch as cloudwatch,
  aws_cloudwatch_actions as cwActions,
  aws_dynamodb as dynamodb,
  aws_events as events,
  aws_events_targets as targets,
  aws_lambda as lambda,
  aws_lambda_nodejs as nodejs,
  aws_logs as logs,
  aws_s3 as s3,
  aws_s3_deployment as s3deploy,
  aws_sns as sns,
  aws_sns_subscriptions as subs,
} from "aws-cdk-lib";
import type { Construct } from "constructs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "../..");

export interface AuroraStackProps extends StackProps {
  /** Optional email for alarms (upstream format changes, ingest failures). */
  alertEmail?: string;
  /** Identifying User-Agent for NOAA and MET Norway. */
  userAgent?: string;
}

/**
 * One CloudFront distribution serves everything:
 *   /*      → the web app (S3)
 *   /v1/*   → the API Lambda (function URL, signed by CloudFront)
 * An ingest Lambda refreshes the space-weather snapshot in S3 every 5 minutes.
 */
export class AuroraStack extends Stack {
  constructor(scope: Construct, id: string, props: AuroraStackProps = {}) {
    super(scope, id, props);

    const data = new s3.Bucket(this, "Data", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const cache = new dynamodb.Table(this, "Cache", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const environment: Record<string, string> = {
      SNAPSHOT_BUCKET: data.bucketName,
      CACHE_TABLE: cache.tableName,
      NODE_OPTIONS: "--enable-source-maps",
    };
    if (props.userAgent) environment.UPSTREAM_USER_AGENT = props.userAgent;

    const common: Partial<nodejs.NodejsFunctionProps> = {
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: repoRoot,
      depsLockFilePath: join(repoRoot, "package-lock.json"),
      environment,
      bundling: { format: nodejs.OutputFormat.ESM, target: "node24", sourceMap: true, minify: true, mainFields: ["module", "main"] },
    };

    const ingestLogs = new logs.LogGroup(this, "IngestLogs", { retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY });
    const ingest = new nodejs.NodejsFunction(this, "Ingest", {
      ...common,
      entry: join(here, "../src/handlers/ingest.ts"),
      memorySize: 512,
      timeout: Duration.seconds(60),
      logGroup: ingestLogs,
    });
    data.grantReadWrite(ingest);
    new events.Rule(this, "IngestSchedule", {
      schedule: events.Schedule.rate(Duration.minutes(5)),
      targets: [new targets.LambdaFunction(ingest, { retryAttempts: 0 })],
    });

    const apiLogs = new logs.LogGroup(this, "ApiLogs", { retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY });
    const api = new nodejs.NodejsFunction(this, "Api", {
      ...common,
      entry: join(here, "../src/handlers/api.ts"),
      memorySize: 1024,
      timeout: Duration.seconds(15),
      logGroup: apiLogs,
    });
    data.grantRead(api);
    cache.grantReadWriteData(api);
    const apiUrl = api.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.AWS_IAM });

    // Web app
    const site = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const apiCache = new cloudfront.CachePolicy(this, "ApiCache", {
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.allowList("lat", "lon", "at"),
      defaultTtl: Duration.seconds(0),
      minTtl: Duration.seconds(0),
      maxTtl: Duration.minutes(10),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
    });

    const distribution = new cloudfront.Distribution(this, "Cdn", {
      defaultRootObject: "index.html",
      priceClass: cloudfront.PriceClass.PRICE_CLASS_ALL,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(site),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        compress: true,
      },
      additionalBehaviors: {
        "/v1/*": {
          origin: origins.FunctionUrlOrigin.withOriginAccessControl(apiUrl),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD_OPTIONS,
          cachePolicy: apiCache,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          compress: true,
        },
      },
      errorResponses: [{ httpStatus: 404, responseHttpStatus: 200, responsePagePath: "/index.html", ttl: Duration.minutes(5) }],
    });

    const webDist = join(repoRoot, "web/dist");
    if (existsSync(webDist)) {
      new s3deploy.BucketDeployment(this, "DeploySite", {
        sources: [s3deploy.Source.asset(webDist)],
        destinationBucket: site,
        distribution,
        distributionPaths: ["/index.html"],
        memoryLimit: 512,
      });
    }

    // Alarms: an upstream source failing (outage or format change), or ingest erroring.
    const topic = new sns.Topic(this, "Alerts");
    if (props.alertEmail) topic.addSubscription(new subs.EmailSubscription(props.alertEmail));
    const sourceFailed = new logs.MetricFilter(this, "SourceFailedFilter", {
      logGroup: ingestLogs,
      metricNamespace: "Aurora",
      metricName: "SourceFailed",
      filterPattern: logs.FilterPattern.stringValue("$.event", "=", "source_failed"),
      metricValue: "1",
      defaultValue: 0,
    });
    const alarms = [
      new cloudwatch.Alarm(this, "SourceFailedAlarm", {
        alarmDescription: "A NOAA source has failed for 30 minutes (outage or format change).",
        metric: sourceFailed.metric({ statistic: "Sum", period: Duration.minutes(5) }),
        threshold: 1,
        evaluationPeriods: 6,
        datapointsToAlarm: 6,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      }),
      new cloudwatch.Alarm(this, "IngestErrorsAlarm", {
        alarmDescription: "The ingest Lambda is failing.",
        metric: ingest.metricErrors({ period: Duration.minutes(15) }),
        threshold: 2,
        evaluationPeriods: 1,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      }),
    ];
    for (const a of alarms) a.addAlarmAction(new cwActions.SnsAction(topic));

    new CfnOutput(this, "Url", { value: `https://${distribution.distributionDomainName}` });
    new CfnOutput(this, "IngestFunction", { value: ingest.functionName });
  }
}
