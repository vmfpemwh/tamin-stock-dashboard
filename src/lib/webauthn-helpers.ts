export function getRpConfig(req: Request): {
  rpID: string;
  rpName: string;
  origin: string;
} {
  const hostHeader =
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    "localhost:3000";
  const host = hostHeader.split(",")[0].trim();
  const protoHeader =
    req.headers.get("x-forwarded-proto") ||
    (host.startsWith("localhost") || host.startsWith("127.0.0.1")
      ? "http"
      : "https");
  const proto = protoHeader.split(",")[0].trim();
  const rpID = host.split(":")[0];
  const origin = `${proto}://${host}`;
  return {
    rpID,
    rpName: "Tamin Stock OS",
    origin,
  };
}

export function detectDeviceLabel(userAgent: string): string {
  const ua = userAgent || "";
  if (/iPhone/i.test(ua)) return "iPhone (Face ID)";
  if (/iPad/i.test(ua)) return "iPad (Face ID / Touch ID)";
  if (/Macintosh|Mac OS X/i.test(ua)) return "Mac (Touch ID)";
  if (/Android/i.test(ua)) return "Android 생체인증";
  if (/Windows/i.test(ua)) return "Windows Hello";
  return "내 기기 패스키";
}
