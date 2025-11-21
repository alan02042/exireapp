/** @type {import('next').NextConfig} */

const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self';",

      // Scripts (Auth, reCAPTCHA, Maps, jsDelivr)
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.google.com https://recaptcha.google.com https://www.recaptcha.net https://apis.google.com https://www.gstatic.com https://www.gstatic.com/recaptcha/ https://maps.googleapis.com https://maps.gstatic.com https://cdn.jsdelivr.net;",
      "script-src-elem 'self' 'unsafe-inline' 'unsafe-eval' https://www.google.com https://recaptcha.google.com https://www.recaptcha.net https://apis.google.com https://www.gstatic.com https://maps.googleapis.com https://maps.gstatic.com https://cdn.jsdelivr.net;",

      // Styles (Google Fonts + jsDelivr)
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net;",
      "style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net;",

      // Fonts
      "font-src 'self' https://fonts.gstatic.com data:;",

      // Images (Maps tiles/markers, ggpht, Storage, placeholders)
      "img-src 'self' data: blob: https://www.google.com https://firebasestorage.googleapis.com https://*.firebasestorage.app https://recaptcha.google.com https://www.recaptcha.net https://www.gstatic.com https://maps.googleapis.com https://maps.gstatic.com https://*.ggpht.com https://storage.googleapis.com https://placehold.co;",

      // Fetch/XHR/WebSockets (Firebase + Algolia + Workstations)
      "connect-src 'self' https://www.google.com https://*.firebasestorage.app https://firebasestorage.googleapis.com https://storage.googleapis.com https://cdn.jsdelivr.net https://apis.google.com https://recaptcha.google.com https://www.recaptcha.net https://www.gstatic.com https://www.gstatic.com/recaptcha/ https://maps.googleapis.com https://maps.gstatic.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://content-firebaseappcheck.googleapis.com https://*.algolia.net https://*.algolianet.com https://*.cluster-aj77uug3sjd4iut4ev6a4jbtf2.cloudworkstations.dev wss: wss://*.cluster-aj77uug3sjd4iut4ev6a4jbtf2.cloudworkstations.dev;",

      // Iframes (Auth/recaptcha)
      "frame-src 'self' https://www.google.com https://recaptcha.google.com https://www.gstatic.com https://www.recaptcha.net https://apis.google.com https://accounts.google.com https://exire-go-out-find-connections.firebaseapp.com https://exire-go-out-find-connections.web.app https://*.firebaseapp.com https://*.web.app;",

      "worker-src 'self' blob:;",
      "object-src 'none';"
    ].join(' ')
  }
];

const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true
  },

  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'placehold.co' },
      { protocol: 'https', hostname: 'storage.googleapis.com' },
      { protocol: 'https', hostname: 'firebasestorage.googleapis.com' },
      { protocol: 'https', hostname: '*.firebasestorage.app' }
    ]
  },

  experimental: {
    serverActions: { bodySizeLimit: '5mb' }
  },

  webpack: (config, { isServer, dev }) => {
    config.experiments = {
      ...config.experiments,
      asyncWebAssembly: true,
      layers: true
    };

    // Don’t bundle firebase-admin on the client
    if (!isServer) {
      config.resolve.alias['firebase-admin'] = false;
    }

    // Workstations dev polling
    if (dev && !isServer) {
      config.watchOptions = { poll: 1000, aggregateTimeout: 200 };
    }

    return config;
  },

  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders
      }
    ];
  }
};

export default nextConfig;
