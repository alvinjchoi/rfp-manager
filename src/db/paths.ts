import path from "node:path";

export function getDataDir(): string {
  const configured = process.env.DATA_DIR;
  if (configured) {
    return path.resolve(/* turbopackIgnore: true */ configured);
  }
  return path.join(process.cwd(), "data");
}

export function getDatabasePath(): string {
  const configured = process.env.DATABASE_PATH;
  if (configured) {
    return path.resolve(/* turbopackIgnore: true */ configured);
  }
  return path.join(getDataDir(), "rfp-manager.db");
}

export function getUploadDir(): string {
  const configured = process.env.UPLOAD_DIR;
  if (configured) {
    return path.resolve(/* turbopackIgnore: true */ configured);
  }
  return path.join(getDataDir(), "uploads");
}
