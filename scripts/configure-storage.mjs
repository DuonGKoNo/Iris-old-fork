import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { S3Client, CreateBucketCommand } = require('@aws-sdk/client-s3');
const { ObjectStorage, storageConfigSchema } = require('../packages/media-core/dist');
if (!['localhost', '127.0.0.1'].includes(new URL(process.env.S3_ENDPOINT).hostname)) throw new Error('Script chỉ cấu hình storage local.');
const cfg = storageConfigSchema.parse(process.env);
const rawS3 = new S3Client({
  endpoint: cfg.S3_ENDPOINT,
  region: cfg.S3_REGION,
  forcePathStyle: true,
  credentials: { accessKeyId: cfg.S3_ACCESS_KEY, secretAccessKey: cfg.S3_SECRET_KEY },
});
try {
  await rawS3.send(new CreateBucketCommand({ Bucket: cfg.S3_BUCKET }));
} catch (err) {
  if (!['BucketAlreadyOwnedByYou', 'BucketAlreadyExists'].includes(err?.name)) throw err;
} finally {
  rawS3.destroy();
}
const storage = new ObjectStorage(cfg);
try { await storage.configureBrowser(process.env.WEB_ORIGIN); console.log('Đã cấu hình CORS bucket cho WEB_ORIGIN.'); }
finally { storage.close(); }
