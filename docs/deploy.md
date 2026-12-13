# Deploying to AWS

Everything runs in **us-east-1** as one CloudFormation stack (`Aurora`), defined in
`backend/infra/stack.ts`:

- **CloudFront** serves the web app from S3, and routes `/v1/*` to the API Lambda
  through a function URL that only CloudFront can call (origin access control).
- **Ingest Lambda**, every 5 minutes: fetches NOAA (OVATION, Kp, solar wind) and
  writes `space-weather/latest.json` to S3. Every 30 minutes it also refreshes
  global cloud cover from NOAA GFS (`weather/clouds.json`, ~85 KB).
- **API Lambda:** builds forecasts. Cloud cover comes from MET Norway and is cached
  in DynamoDB per ~11 km cell, honouring MET Norway's caching terms.
- **Alarms:** if a NOAA source fails for 30 minutes (outage, or a format change like
  the 2026 one) or ingest errors, an SNS topic is notified (optional email).

Expected cost at low traffic: a few US dollars a month or less. CloudFront, Lambda,
DynamoDB on-demand and S3 are all pay-per-use.

## Option A: GitHub Actions (recommended)

1. In AWS IAM, create a user for deployments. Give it permission to deploy CDK
   stacks. The simplest choice is `AdministratorAccess`; a tighter alternative is
   to allow `sts:AssumeRole` on the `cdk-*` roles that `cdk bootstrap` creates.
   Create an access key for it.
2. In GitHub, under **Settings → Secrets and variables → Actions**, add
   `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`.
3. Under **Actions → Deploy to AWS → Run workflow**, optionally enter an email for
   alarms.

The run summary shows the site URL (`https://xxxx.cloudfront.net`). The first deploy
takes about 5–10 minutes, mostly CloudFront.

## Option B: from a machine with AWS credentials

```sh
npm ci
VITE_DATA_MODE=api npm run build -w web
cd backend
npx cdk bootstrap          # once per account/region
npx cdk deploy             # add --context alertEmail=you@example.com for alarm emails
```

## Configuration

- `--context upstreamUserAgent="aurora/1.0 you@example.com"`: MET Norway asks for
  contact details in the User-Agent. The default points to the GitHub repository.
- Tear down with `npx cdk destroy`. Buckets and the cache table are deleted with
  the stack.
