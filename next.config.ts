import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // KB uploads flow through a Server Action; the default 1MB body cap is too
      // small. 50MB matches KB_MAX_FILE_SIZE_BYTES (lib/bots-shared.ts) and the
      // bot's kb_max_file_size_mb default — keep these three in sync.
      bodySizeLimit: "50mb",
    },
  },
};

// Default request config path: ./i18n/request.ts
const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
