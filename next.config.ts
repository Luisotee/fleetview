import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // DoS guard on the Server Action request body. Deliberately ~10% above the
      // 50MB KB file limit (KB_MAX_FILE_SIZE_BYTES / bot kb_max_file_size_mb): the
      // multipart envelope (boundaries, headers, the botId arg) makes the body
      // larger than the file, so an equal cap would 413 a legitimate 50MB upload.
      bodySizeLimit: "55mb",
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          // Only frame-ancestors: a full CSP would block Next's inline scripts.
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
};

// Default request config path: ./i18n/request.ts
const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
