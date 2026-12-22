// The budget app: web, api, jobs and Postgres. Runs in the panel's template sandbox (Seylo's templates/README.md).

import { env, PRIMARY_DOMAIN, randomBase64, ref } from "~templates-utils";

interface Input {
  serviceName: string;
  registry: string;
  version: string;
  veriflyToken: string;
  anthropicKey?: string;
}

export function generate(input: Input) {
  const web = input.serviceName;
  const api = `${web}-api`;
  const jobs = `${web}-jobs`;
  const db = `${web}-db`;
  const image = (part: string) => ({ type: "image", image: `${input.registry.trim().replace(/[-/]+$/, "")}-${part}:${input.version.trim()}` });
  // The api and the jobs share one database and one set of keys.
  const server = env({
    DATABASE_URL: ref(db, "INTERNAL_URL"),
    WEB_URL: ref(web, "URL"),
    BETTER_AUTH_SECRET: randomBase64(32),
    SEAL_KEYS: `k1:${randomBase64(32)}`,
    VERIFLY_TOKEN: input.veriflyToken.trim(),
    ANTHROPIC_API_KEY: input.anthropicKey?.trim() || null,
  });
  return {
    services: [
      { type: "postgres", data: { serviceName: db, version: "18", database: "yitra" } },
      { type: "app", data: { serviceName: api, source: image("api"), env: server, ports: [4601] } },
      { type: "app", data: { serviceName: jobs, source: image("jobs"), env: server } },
      {
        type: "app",
        data: {
          serviceName: web,
          source: image("web"),
          env: env({ API_INTERNAL_URL: ref(api, "INTERNAL_URL") }),
          domains: [{ host: PRIMARY_DOMAIN, port: 4600 }],
        },
      },
    ],
  };
}
