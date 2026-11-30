import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";
export const dynamic = "force-static";

export default async function AppleIcon() {
  const svg = await readFile(path.join(process.cwd(), "src/app/icon.svg"));
  return new ImageResponse(<img width={180} height={180} src={`data:image/svg+xml;base64,${svg.toString("base64")}`} />, size);
}
