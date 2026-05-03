import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListBucketsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type _Object,
  type ObjectIdentifier,
  type S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { promisify } from "node:util";
import { pipeline } from "node:stream";
import fs from "node:fs";
import path from "node:path";
import mime from "mime-types";
import {
  type S3Config,
  buildObjectUrl,
  buildS3Uri,
  createS3Client,
  getS3Config,
  normalizePrefix,
  requireBucket,
} from "./s3-config";

const streamPipeline = promisify(pipeline);

export interface ListParams {
  bucket?: string;
  prefix?: string;
  pageSize?: number;
  continuationToken?: string;
  delimiter?: string;
}

export interface ListResult {
  bucket: string;
  prefix?: string;
  objects: _Object[];
  prefixes: string[];
  nextContinuationToken?: string;
}

export interface UploadParams {
  bucket?: string;
  prefix?: string;
  key?: string;
  contentType?: string;
  body: Buffer | string | NodeJS.ReadableStream;
}

export interface DeletePrefixResult {
  deletedCount: number;
  errors: string[];
}

export async function listBuckets(client: S3Client) {
  const response = await client.send(new ListBucketsCommand({}));
  return response.Buckets ?? [];
}

export async function headBucket(client: S3Client, bucket: string) {
  await client.send(new HeadBucketCommand({ Bucket: bucket }));
}

export async function listObjects(client: S3Client, config: S3Config, params: ListParams): Promise<ListResult> {
  const bucket = requireBucket(config, params.bucket);
  const response = await client.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: params.prefix,
      MaxKeys: params.pageSize ?? 100,
      ContinuationToken: params.continuationToken,
      Delimiter: params.delimiter ?? "/",
    }),
  );

  return {
    bucket,
    prefix: params.prefix,
    objects: response.Contents ?? [],
    prefixes: (response.CommonPrefixes ?? [])
      .map((entry) => entry.Prefix)
      .filter((value): value is string => Boolean(value)),
    nextContinuationToken: response.IsTruncated ? response.NextContinuationToken : undefined,
  };
}

export async function uploadObject(client: S3Client, config: S3Config, params: UploadParams) {
  const bucket = requireBucket(config, params.bucket);
  const key = params.key ?? buildUploadKey(params.prefix, config.defaultPrefix);
  const contentType = params.contentType || mime.lookup(key) || "application/octet-stream";
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: params.body,
      ContentType: contentType || undefined,
    }),
  );
  return { bucket, key, url: buildObjectUrl(config, bucket, key), s3Uri: buildS3Uri(bucket, key) };
}

export async function downloadObject(
  client: S3Client,
  config: S3Config,
  bucket: string,
  key: string,
  outputDir: string,
) {
  const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!response.Body) {
    throw new Error("No response body received from S3");
  }
  await fs.promises.mkdir(outputDir, { recursive: true });
  const baseName = path.basename(key);
  const filePath = path.join(outputDir, baseName);
  await streamPipeline(response.Body as NodeJS.ReadableStream, fs.createWriteStream(filePath));
  return filePath;
}

export async function deleteObject(client: S3Client, bucket: string, key: string) {
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

export async function deleteByPrefix(
  client: S3Client,
  config: S3Config,
  bucket: string,
  prefix: string,
): Promise<DeletePrefixResult> {
  let continuationToken: string | undefined;
  let deletedCount = 0;
  const errors: string[] = [];

  do {
    const list = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
        MaxKeys: 1000,
      }),
    );

    const identifiers: ObjectIdentifier[] = (list.Contents ?? []).map((obj) => ({ Key: obj.Key! }));
    if (identifiers.length === 0) {
      break;
    }

    const deleteResponse = await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: identifiers, Quiet: false },
      }),
    );

    deletedCount += deleteResponse.Deleted?.length ?? 0;
    if (deleteResponse.Errors?.length) {
      errors.push(...deleteResponse.Errors.map((err) => `${err.Key ?? "unknown"}: ${err.Message ?? "Unknown error"}`));
    }

    continuationToken = list.IsTruncated ? list.NextContinuationToken : undefined;
  } while (continuationToken);

  return { deletedCount, errors };
}

export async function createPresignedUrl(client: S3Client, bucket: string, key: string, expiresInSeconds: number) {
  const command = new GetObjectCommand({ Bucket: bucket, Key: key });
  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

function buildUploadKey(prefix?: string, fallbackPrefix?: string) {
  const uniqueName = `clipboard-upload-${Date.now()}`;
  const effectivePrefix = normalizePrefix(prefix ?? fallbackPrefix ?? undefined);
  if (!effectivePrefix) {
    return uniqueName;
  }
  return `${effectivePrefix}${uniqueName}`;
}

export function createClientFromPreferences(): { client: S3Client; config: S3Config } {
  const config = getS3Config();
  const client = createS3Client(config);
  return { client, config };
}
