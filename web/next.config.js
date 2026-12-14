/** @type {import('next').NextConfig} */
const nextConfig = {
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  devIndicators: false,
  serverExternalPackages: ["bullmq", "ioredis", "imapflow", "mailparser", "puppeteer", "nodemailer"],
  outputFileTracingIncludes: { "/*": ["./src/lib/dorks/*.txt", "./node_modules/.prisma/client/*"] },
};

module.exports = nextConfig;
