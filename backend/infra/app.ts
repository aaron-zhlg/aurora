import { App } from "aws-cdk-lib";
import { AuroraStack } from "./stack.js";

const app = new App();
new AuroraStack(app, "Aurora", {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-1" },
  description: "Aurora forecast: web app, API and space-weather ingest",
  alertEmail: app.node.tryGetContext("alertEmail"),
  userAgent: app.node.tryGetContext("upstreamUserAgent"),
});
