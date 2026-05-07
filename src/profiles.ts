import { LocalStorage } from "@raycast/api";

const PROFILES_KEY = "s3-profiles";
const ACTIVE_PROFILE_KEY = "s3-active-profile";

export interface S3Profile {
  id: string;
  name: string;
  provider: string; // Provider preset ID (aws, cloudflare-r2, minio, etc.)
  region: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  awsProfile?: string;
  defaultBucket?: string;
  defaultPrefix?: string;
  customEndpoint?: string;
  endpointPlaceholderValues?: Record<string, string>; // Store placeholder values (accountId, etc.)
  forcePathStyle: boolean;
  cdnDomain?: string;
  presignedUrlExpirySeconds: number;
  conflictPolicy: "prompt" | "overwrite" | "skip" | "rename";
  namingPattern?: string; // Pattern for uploaded file names
  createdAt: number;
  updatedAt: number;
}

export type ProfileInput = Omit<S3Profile, "id" | "createdAt" | "updatedAt">;

export async function getProfiles(): Promise<S3Profile[]> {
  const raw = await LocalStorage.getItem<string>(PROFILES_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveProfiles(profiles: S3Profile[]): Promise<void> {
  await LocalStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
}

export async function getActiveProfileId(): Promise<string | undefined> {
  return await LocalStorage.getItem<string>(ACTIVE_PROFILE_KEY);
}

export async function setActiveProfileId(id: string): Promise<void> {
  await LocalStorage.setItem(ACTIVE_PROFILE_KEY, id);
}

export async function getActiveProfile(): Promise<S3Profile | undefined> {
  const profiles = await getProfiles();
  const activeId = await getActiveProfileId();
  if (!activeId) {
    return profiles[0];
  }
  return profiles.find((p) => p.id === activeId) ?? profiles[0];
}

export async function createProfile(input: ProfileInput): Promise<S3Profile> {
  const profiles = await getProfiles();
  const now = Date.now();
  const profile: S3Profile = {
    ...input,
    id: generateId(),
    createdAt: now,
    updatedAt: now,
  };
  profiles.push(profile);
  await saveProfiles(profiles);
  // Auto-select if first profile
  if (profiles.length === 1) {
    await setActiveProfileId(profile.id);
  }
  return profile;
}

export async function updateProfile(id: string, updates: Partial<ProfileInput>): Promise<S3Profile | undefined> {
  const profiles = await getProfiles();
  const index = profiles.findIndex((p) => p.id === id);
  if (index === -1) {
    return undefined;
  }
  const updated = {
    ...profiles[index],
    ...updates,
    updatedAt: Date.now(),
  };
  profiles[index] = updated;
  await saveProfiles(profiles);
  return updated;
}

export async function deleteProfile(id: string): Promise<boolean> {
  const profiles = await getProfiles();
  const filtered = profiles.filter((p) => p.id !== id);
  if (filtered.length === profiles.length) {
    return false;
  }
  await saveProfiles(filtered);
  // If deleted the active profile, switch to first available
  const activeId = await getActiveProfileId();
  if (activeId === id) {
    if (filtered.length > 0) {
      await setActiveProfileId(filtered[0].id);
    } else {
      await LocalStorage.removeItem(ACTIVE_PROFILE_KEY);
    }
  }
  return true;
}

export async function duplicateProfile(id: string, newName: string): Promise<S3Profile | undefined> {
  const profiles = await getProfiles();
  const source = profiles.find((p) => p.id === id);
  if (!source) {
    return undefined;
  }
  const input: ProfileInput = {
    name: newName,
    provider: source.provider,
    region: source.region,
    accessKeyId: source.accessKeyId,
    secretAccessKey: source.secretAccessKey,
    sessionToken: source.sessionToken,
    awsProfile: source.awsProfile,
    defaultBucket: source.defaultBucket,
    defaultPrefix: source.defaultPrefix,
    customEndpoint: source.customEndpoint,
    endpointPlaceholderValues: source.endpointPlaceholderValues,
    forcePathStyle: source.forcePathStyle,
    cdnDomain: source.cdnDomain,
    presignedUrlExpirySeconds: source.presignedUrlExpirySeconds,
    conflictPolicy: source.conflictPolicy,
    namingPattern: source.namingPattern,
  };
  return createProfile(input);
}

function generateId(): string {
  return `profile-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function profileToS3Config(profile: S3Profile) {
  return {
    region: profile.region,
    profileName: profile.awsProfile,
    accessKeyId: profile.accessKeyId,
    secretAccessKey: profile.secretAccessKey,
    sessionToken: profile.sessionToken,
    defaultBucket: profile.defaultBucket,
    defaultPrefix: profile.defaultPrefix,
    conflictPolicy: profile.conflictPolicy,
    presignedUrlExpirySeconds: profile.presignedUrlExpirySeconds,
    customEndpoint: profile.customEndpoint,
    forcePathStyle: profile.forcePathStyle,
    cdnDomain: profile.cdnDomain,
  };
}

export function buildCdnUrl(cdnDomain: string, key: string): string {
  const cleanDomain = cdnDomain.replace(/\/+$/, "");
  const encodedKey = key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  if (!/^https?:\/\//i.test(cleanDomain)) {
    return `https://${cleanDomain}/${encodedKey}`;
  }
  return `${cleanDomain}/${encodedKey}`;
}
