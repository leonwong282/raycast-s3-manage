# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- **Start development**: `npm run dev` (live reload via Raycast CLI)
- **Build for production**: `npm run build`
- **Lint and format**: `npm run lint` (ESLint + Prettier via Raycast CLI)
- **Auto-fix linting**: `npm run fix-lint`
- **Publish to Raycast Store**: `npm run publish`

## Architecture and Structure

This is a Raycast extension for managing S3 and S3-compatible storage (AWS, Cloudflare R2, MinIO, Backblaze B2, DigitalOcean Spaces, Wasabi). The codebase is organized around a **profile-based multi-provider system**.

### Core Concepts

**Profiles** (`src/profiles.ts`): All S3 configuration flows through profiles stored in Raycast's LocalStorage. Each profile contains:
- Provider type (AWS, R2, MinIO, etc.) with provider-specific settings
- Credentials (explicit keys or AWS profile name)
- Default bucket/prefix, CDN domain, naming patterns
- Presigned URL expiry and conflict policy

**Provider Presets** (`src/providers.ts`): Predefined configurations for each storage provider (endpoint templates, region options, path-style requirements, credential help text). When adding a new provider, define it here with `endpointTemplate` placeholders and `forcePathStyle` setting.

**S3 Client Factory** (`src/s3-config.ts`): Handles three credential patterns:
1. Explicit credentials (required for non-AWS providers)
2. AWS profile name (uses credential chain)
3. Environment/instance credentials (AWS fallback)

Custom endpoints require explicit credentials and throw an error otherwise. Always destroy clients on component unmount.

**S3 Operations** (`src/aws.ts`): Direct AWS SDK operations (list, upload, download, delete, presign). Handles pagination via continuation tokens and batch deletes up to 1000 objects per request.

### Commands

- `manage-profiles.tsx` - Create, edit, switch profiles; test connections
- `browse.tsx` - Navigate buckets, preview images, copy URLs, download/delete objects, presign URLs
- `upload-clipboard.tsx` - Detect clipboard content (images, files, text, URLs) and upload with naming patterns
- `delete-prefix.tsx` - Bulk delete all objects sharing a prefix/folder

### Key Patterns

**Profile-First Loading**: Commands always load the active profile first, never use preference values directly:
```typescript
const activeProfile = await getActiveProfile();
if (activeProfile) {
  const config = profileToS3Config(activeProfile);
  const client = createS3Client(config);
}
```

**Clipboard Upload Workflow**: Multi-stage detection (AppleScript for images on macOS, Raycast API fallback) → naming pattern resolution → stream/buffer upload.

**Browse Navigation**: State combines bucket selection, prefix navigation, and pagination. Prefixes (folders) are separated from objects (files). Parent navigation uses `parentPrefix()` helper.

**Image Previews**: Use markdown syntax with Raycast width constraint (`![](url?raycast-width=400)`). CDN URLs from `profile.cdnDomain` override S3 URLs when set.

**Prefix Normalization**: Always use `normalizePrefix()` to ensure trailing slashes. Use `joinKey()` to safely combine prefix + key.

## Important Implementation Details

- **Credentials**: Non-AWS providers (R2, MinIO, B2) require explicit `accessKeyId` and `secretAccessKey`. AWS can optionally use `awsProfile` for credential chain.
- **Path-Style Requests**: Cloudflare R2 requires path-style disabled; MinIO requires it enabled. This is preset per provider.
- **Bucket Listing**: Some S3-compatible services don't support global bucket listing. Browse command includes "Add Bucket" action (`⌘+B`) for manual entry.
- **Pagination**: Browse loads 100 objects per page via continuation tokens. Not configurable via UI.
- **Presigned URLs**: Expiry is per-profile, not per-action configurable.

## Anti-Patterns to Avoid

❌ Don't access preferences directly in command components — profiles supersede preferences  
❌ Don't create S3 clients without destroying them on unmount  
❌ Don't hardcode provider-specific logic — use `getProviderById()` and preset definitions  
❌ Don't forget to handle `ListBuckets` permission failures — allow manual bucket entry  
❌ Don't assume all S3-compatible services support bucket listing globally  

## Testing

Use "Test Connection" action in Manage Profiles to validate credentials. For R2: verify region is `"auto"` and path-style is disabled. For MinIO: enable path-style. No automated test suite exists; manual testing via the Raycast CLI is the standard approach.

## Platform Notes

- **macOS**: Clipboard image detection via AppleScript (not exposed by Raycast API)
- **Windows**: Clipboard detection via Raycast API only (no image extraction)
- Both platforms supported in `package.json`
