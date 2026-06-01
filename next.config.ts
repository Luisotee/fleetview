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
};

// Default request config path: ./i18n/request.ts
const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
