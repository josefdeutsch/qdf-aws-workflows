# Python CDK serverless application

The CDK app defines a regional application stack and a CloudFront dependency
stack in `us-east-1`. The separate connection test creates one standard SSM
parameter and runs when no deployment configuration is supplied.

## Artifact locations

The main stack's foundation pass creates Cognito, AppSync Events, two private
ECR repositories, and a private versioned S3 bucket. It exposes these outputs:

| Output | What goes there |
| --- | --- |
| `WebImageRepositoryUri` | The Next.js Lambda container image. |
| `WorkerImageRepositoryUri` | The background worker Lambda container image. |
| `MigrationArtifactBucketName` | The migration ZIP, with `index.mjs` exporting `handler` and the `migrations/` directory at its root. |
| `EventHttpEndpoint` | The HTTPS endpoint the Next.js image needs at build time. |

Use single-platform `linux/arm64` images. Build the web image with
`NEXT_PUBLIC_EVENT_HTTP_ENDPOINT` set to the output above,
`NEXT_PUBLIC_AWS_REGION` set to the main stack Region, and
`ALLOWED_ORIGIN_HOST` set to `*.cloudfront.net` for the generated hostname.
Use unique release tags for the image uploads. Record the two ECR digests and
the S3 object's key and version ID in the full deployment configuration.
The repositories and bucket are retained on stack deletion so their release
artifacts remain available.

## Configuration

Copy [foundation.example.json](foundation.example.json) for the first pass.
Copy [deployment.example.json](deployment.example.json) for the full
application. Use the same account and Region for both configurations.
Replace the placeholder digests and ZIP version with the uploaded artifacts'
values. Existing ECR image URIs and an existing S3 bucket can also be specified.
Use the full configuration for subsequent updates to a full stack.

To generate the templates locally, install the Python dependencies from
`requirements.txt` in a virtual environment and use the AWS CDK CLI:

```bash
cdk synth --no-lookups -c config=foundation.example.json
cdk synth --no-lookups -c config=deployment.example.json
```
