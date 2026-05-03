# S3 Manage - Raycast Extension Development Guide

## Project Overview

A Raycast extension for managing Amazon S3 and S3-compatible storage (Cloudflare R2, MinIO, Backblaze B2, etc.). Built with TypeScript, React (via Raycast API), and AWS SDK v3.

**Core Architecture**: Profile-based multi-provider system with four primary commands:
- `manage-profiles.tsx` - Create/edit/switch connection profiles
- `browse.tsx` - Navigate S3 buckets and manage objects
- `upload-clipboard.tsx` - Upload clipboard content (images, files, text, URLs)
- `delete-prefix.tsx` - Bulk delete objects by prefix

## Critical Patterns

### Profile System (`profiles.ts`)
All S3 configuration flows through profiles stored in LocalStorage. **Never** use preference values directly in commands - always load the active profile first:

```typescript
const activeProfile = await getActiveProfile();
if (activeProfile) {
  const config = profileToS3Config(activeProfile);
  const client = createS3Client(config);
}
```

Profiles include provider-specific settings (`provider`, `endpointPlaceholderValues`), CDN domains, and naming patterns. The `profileToS3Config()` converter bridges profiles to the S3Config interface used by AWS SDK operations.

### Provider Presets (`providers.ts`)
Storage provider definitions auto-configure endpoints, regions, and path-style settings:
- **Cloudflare R2**: Fixed region `"auto"`, requires `accountId` placeholder for endpoint template
- **MinIO**: Force path-style enabled by default
- **AWS S3**: Standard configuration, supports both credential chains and explicit keys

When adding providers: define `endpointTemplate` with placeholders (e.g., `{accountId}`, `{region}`), specify `forcePathStyle`, and provide `credentialsHelp` text. Endpoint URLs are built via `buildEndpointFromTemplate()`.

### S3 Client Creation (`s3-config.ts`)
The `createS3Client()` function handles three credential patterns:
1. **Explicit credentials** (required for non-AWS): `accessKeyId` + `secretAccessKey`
2. **AWS profile name**: Uses `defaultProvider()` from AWS SDK
3. **Environment/instance credentials**: Falls back to AWS credential chain

Custom endpoints require explicit credentials - the function throws an error otherwise. Always destroy clients when components unmount to prevent memory leaks.

### Clipboard Upload Workflow (`upload-clipboard.tsx`)
Multi-stage detection for clipboard content:
1. Try `tryExtractClipboardImage()` via AppleScript (macOS-specific) for image data not exposed by Raycast API
2. Fall back to `Clipboard.read()` for files, text, and URLs
3. Resolve content to `ClipboardPayload` with `kind`, `path`, `url`, or `text`
4. Apply naming pattern via `resolveNamingPattern()` with context (name, ext, type, timestamp)
5. Stream or buffer body to `uploadObject()`

Pattern system uses 9+ variables (`{name}`, `{datetime}`, `{uuid}`, etc.) with profile-level defaults per content type.

### Browse Navigation (`browse.tsx`)
State management combines bucket selection, prefix navigation, and pagination:
- `selectedBucket` + `currentPrefix` determine list scope
- `state.prefixes` vs `state.objects` separate folders from files
- `.nextToken` enables "Load more" pagination
- Parent navigation via `parentPrefix()` helper

**Image previews** constrain size using Raycast's markdown syntax: `![alt](url?raycast-width=400)`. CDN URLs override S3 URLs when `profile.cdnDomain` is set.

Bucket dropdown includes "Add Bucket" action (`⌘+B`) to manually add buckets when `ListBuckets` permission is denied.

## Development Workflow

### Build & Dev
```bash
npm run dev      # Live reload with Raycast CLI (ray develop)
npm run build    # Production build
npm run lint     # ESLint + Prettier via Raycast CLI
npm run fix-lint # Auto-fix linting issues
```

The extension uses `@raycast/eslint-config` (flat config format). All TypeScript targets ES2023 with CommonJS modules.

### Testing Configuration
Use "Test Connection" action in Manage Profiles to validate credentials without full operations. For R2: verify region is `"auto"` and path-style is disabled. For MinIO: enable path-style.

## Key Files & Responsibilities

- `profiles.ts` - Profile CRUD, active profile management, LocalStorage interface
- `providers.ts` - Provider presets, endpoint templates, naming pattern resolution
- `s3-config.ts` - AWS SDK client factory, URL builders, prefix normalization
- `aws.ts` - Direct S3 operations (list, upload, download, delete, presign)
- `browse.tsx` - Bucket/object browser with detail view and actions
- `manage-profiles.tsx` - Profile management UI with provider preset integration
- `upload-clipboard.tsx` - Clipboard detection, naming patterns, upload form

## Common Tasks

### Adding a New Provider Preset
1. Add entry to `PROVIDER_PRESETS` in `providers.ts`
2. Define `endpointTemplate` with placeholders or leave undefined for manual entry
3. Set `regionFixed` if region is non-editable (e.g., R2's `"auto"`)
4. Specify `forcePathStyle` boolean
5. Provide `credentialsHelp` and `description` for UI guidance

### Handling Multi-Provider Credentials
Non-AWS providers (R2, MinIO, B2) **require** explicit `accessKeyId` and `secretAccessKey`. AWS profiles can optionally use `awsProfile` (credential chain) instead. Validate in `ProfileForm.handleSubmit()` before saving.

### Image Preview Optimization
Images use markdown syntax with Raycast's width constraint: `![](${url}?raycast-width=400)`. CDN URLs from `profile.cdnDomain` bypass S3 URLs for faster loading. For large images (>5MB), consider presigned URL + browser open instead of inline preview.

### Prefix/Path Normalization
Always use `normalizePrefix()` from `s3-config.ts` to ensure trailing slashes on directory paths. The `joinKey()` helper safely combines prefix + key. Use `parentPrefix()` for "up" navigation in browse view.

## Anti-Patterns to Avoid

❌ **Don't** access preferences directly in command components - profiles supersede preferences  
❌ **Don't** create S3 clients without destroying them on unmount  
❌ **Don't** hardcode provider-specific logic - use `getProviderById()` and preset definitions  
❌ **Don't** forget to handle `ListBuckets` permission failures - allow manual bucket entry  
❌ **Don't** assume all S3-compatible services support bucket listing globally  

## Extension Metadata

- Platforms: macOS, Windows (macOS has additional clipboard image detection via AppleScript)
- Dependencies: `@aws-sdk/client-s3`, `@raycast/api`, `@raycast/utils`, `mime-types`
- License: MIT
- Category: Productivity, Data

## Known Limitations

- Clipboard image detection uses AppleScript (macOS-only) - Windows uses Raycast API fallback
- Provider credential validation only happens during connection test (not at profile save)
- Pagination loads 100 objects per page - not configurable via UI
- Presigned URL expiry is per-profile but not per-action configurable
