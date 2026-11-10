import type { NextConfig } from "next";
const config: NextConfig = {
 output:"standalone",basePath:"/identity",poweredByHeader:false,
 async rewrites(){return [{source:"/api/:path*",destination:(process.env.IDENTITY_GATEWAY_URL||"http://identity-gateway:8082")+"/:path*"}]},
 async headers(){return [{source:"/:path*",headers:[{key:"X-Content-Type-Options",value:"nosniff"},{key:"Referrer-Policy",value:"no-referrer"},{key:"X-Frame-Options",value:"DENY"},{key:"Cache-Control",value:"no-store"}]}]}
};export default config;
