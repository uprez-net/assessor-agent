/** One thing the security profile looks for in a line of code. */
export interface ProfileRule {
  readonly topic: string;
  /** What the line shows, and no more than that. */
  readonly shows: string;
  readonly line: RegExp;
  /** The files it is looked for in; every file when not given. */
  readonly files?: RegExp;
}

const WORKFLOW = /(?:^|\/)(?:\.github\/|\.gitlab-ci|azure-pipelines|Jenkinsfile)/i;
const CONTAINER = /(?:Dockerfile|compose[\w.-]*\.ya?ml)$/i;
const INFRASTRUCTURE = /\.(?:tf|bicep)$/i;

/**
 * What the profile looks for (#303). Fixed patterns over single lines, with no nested repeats, so
 * a hostile file cannot make one slow. Each says only that such a line is there: whether the
 * control works is for the assessor.
 */
export const PROFILE_RULES: readonly ProfileRule[] = [
  {
    topic: "Sign-in",
    shows: "a sign-in library or service is named",
    line: /@(?:auth|clerk|workos-inc)\/|\b(?:next-auth|passport(?:-\w+)?|auth0|cognito|msal|openid-client|saml|keycloak|better-auth|django\.contrib\.auth|devise)\b/i,
  },
  {
    topic: "Sign-in",
    shows: "a second factor is named",
    line: /\b(?:mfa|totp|webauthn|passkeys?|fido2?|two[-_ ]?factor|otplib|speakeasy)\b/i,
  },
  {
    topic: "Sign-in",
    shows: "a password hashing function is named",
    line: /\b(?:argon2(?:id?|\w*)|bcrypt(?:js)?|scrypt|pbkdf2\w*)\b/i,
  },
  {
    topic: "Sign-in",
    shows: "a cookie or session setting is made",
    line: /\b(?:httpOnly|sameSite|SESSION_COOKIE_\w+|cookie\.secure)\b/i,
  },
  {
    topic: "Access control",
    shows: "a role or permission is checked or defined",
    line: /\b(?:hasRole|hasPermission|requireRole|requirePermission|checkPermission|authorize|PreAuthorize|permission_required|rbac|row level security)\b/i,
  },
  {
    topic: "Encryption",
    shows: "encryption is named",
    line: /\b(?:aes-?(?:128|192|256)-?\w*|createCipheriv|chacha20\w*|Fernet|AES\/GCM\w*|libsodium|kms_key_id|kms_key_name|KMSKeyArn)\b/i,
  },
  {
    topic: "Encryption",
    shows: "an old hash or cipher is used",
    line: /(?:createHash\(\s*["'](?:md5|sha1)["']|hashlib\.(?:md5|sha1)\(|MessageDigest\.getInstance\(\s*"(?:MD5|SHA-?1)"|\b(?:des-ede3?|rc4|DESede)\b)/i,
  },
  {
    topic: "Encryption",
    shows: "checking of TLS certificates is switched off",
    line: /(?:rejectUnauthorized\s*[:=]\s*false|verify\s*=\s*False|InsecureSkipVerify\s*:\s*true|NODE_TLS_REJECT_UNAUTHORIZED["'\]]{0,2}\s{0,9}[:= ]\s{0,9}["']?0(?![\w.])|curl\s+(?:-k|--insecure)\b)/,
  },
  {
    topic: "Encryption",
    shows: "a TLS version or HSTS is set",
    line: /(?:Strict-Transport-Security|SECURE_HSTS_SECONDS|ssl_protocols|min(?:imum)?_?(?:tls|protocol)_?version|minVersion\s*:)/i,
  },
  {
    topic: "Web requests",
    shows: "a security header is set",
    line: /(?:Content-Security-Policy|X-Frame-Options|X-Content-Type-Options|\bhelmet\()/i,
  },
  {
    topic: "Web requests",
    shows: "requests from any site are allowed",
    line: /(?:Access-Control-Allow-Origin["']?\s*[,:=]\s*["']?\*|\borigin\s*:\s*["']\*["']|CORS_ALLOW_ALL_ORIGINS\s*=\s*True)/i,
  },
  {
    topic: "Web requests",
    shows: "the rate of requests is limited",
    line: /\b(?:rate[-_ ]?limit\w*|throttl(?:e|ing)\w*|limit_req)\b/i,
  },
  {
    topic: "Web requests",
    shows: "a library that checks input is named",
    line: /["'\s](?:zod|joi|yup|ajv|pydantic|class-validator|marshmallow|fluentvalidation)\b/i,
  },
  {
    topic: "Logging",
    shows: "a logging or monitoring library is named",
    line: /@sentry\/|\b(?:winston|pino|structlog|log4j2?|logback|serilog|zap|opentelemetry|sentry[-_]sdk|datadog|dd-trace)\b/i,
  },
  {
    topic: "Logging",
    shows: "an audit log is named",
    line: /\baudit[-_ ]?(?:log|event|trail)\w*\b/i,
  },
  {
    topic: "Secrets",
    shows: "a secret store is named",
    line: /\b(?:SecretsManager|secretsmanager|secretmanager|KeyVault|hashicorp\/vault|vault_\w+|aws_ssm_parameter|doppler|infisical)\b/i,
  },
  {
    topic: "Build and release",
    shows: "a check for vulnerabilities, secrets or old dependencies runs or is set up",
    line: /\b(?:codeql|snyk|trivy|semgrep|gitleaks|trufflehog|dependabot|renovate|npm audit|pip-audit|govulncheck|sonarqube|package-ecosystem)\b/i,
    files: WORKFLOW,
  },
  {
    topic: "Build and release",
    shows: "tests run in the pipeline",
    line: /\b(?:npm|pnpm|yarn|bun|go|cargo|dotnet|mvn|gradle)\s+(?:run\s+)?test\b|\bpytest\b/i,
    files: WORKFLOW,
  },
  {
    topic: "Build and release",
    shows: "a pipeline step comes from outside",
    line: /\buses:\s*[\w.-]+\/[\w./-]+@\S+/,
    files: WORKFLOW,
  },
  {
    topic: "Containers",
    shows: "a base image is chosen",
    line: /^\s*FROM\s+\S+/i,
    files: CONTAINER,
  },
  {
    topic: "Containers",
    shows: "the user a container runs as is set",
    line: /^\s*USER\s+\S+/i,
    files: CONTAINER,
  },
  {
    topic: "Containers",
    shows: "a container runs with full rights",
    line: /\bprivileged:\s*true\b/i,
  },
  {
    topic: "Infrastructure",
    shows: "an address range that is the whole internet is named",
    line: /["'](?:0\.0\.0\.0\/0|::\/0)["']/,
  },
  {
    topic: "Infrastructure",
    shows: "encryption of stored data is set",
    line: /\b(?:encrypted|storage_encrypted|encryption_at_rest\w*|server_side_encryption\w*|enable_https_traffic_only|supportsHttpsTrafficOnly|encryptionAtHost|requireInfrastructureEncryption|transparentDataEncryption)\b/i,
    files: INFRASTRUCTURE,
  },
  {
    topic: "Infrastructure",
    shows: "public access to storage is set",
    line: /\b(?:block_public_\w+|public_access_prevention|allow_blob_public_access|allowBlobPublicAccess|publicNetworkAccess|acl\s*=\s*"public-\w+")/i,
    files: INFRASTRUCTURE,
  },
  {
    topic: "Infrastructure",
    shows: "backups or their retention are set",
    line: /\b(?:backup_retention_\w+|point_in_time_recovery|aws_backup_\w+|backup_policy|deletion_protection|backupRetentionDays|geoRedundantBackup|enablePurgeProtection|Microsoft\.RecoveryServices)\b/i,
    files: INFRASTRUCTURE,
  },
];
