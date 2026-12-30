import { expect, test } from "bun:test";
import { CLOUD_HOSTS } from "#src/connectors/cloud/readers.ts";
import { connectorProxy } from "#src/proxy-env.ts";

const HOST = "api.github.com";
const PROXY = "http://user:hunter2@proxy.example.test:8080";

test.each<[string, Record<string, string>, string | undefined]>([
  ["none", {}, undefined],
  ["one for plain http only", { HTTP_PROXY: PROXY }, undefined],
  ["one for https, without its password", { HTTPS_PROXY: PROXY }, "proxy.example.test:8080"],
  ["one in lower case, without a scheme", { https_proxy: "proxy.test:3128" }, "proxy.test:3128"],
  ["one for everything", { ALL_PROXY: "http://p.test:1" }, "p.test:1"],
  ["one that cannot be read", { HTTPS_PROXY: "http://" }, "a proxy"],
  ["the host exempted", { HTTPS_PROXY: PROXY, NO_PROXY: `x.test, ${HOST}` }, undefined],
  ["its domain exempted", { HTTPS_PROXY: PROXY, NO_PROXY: ".github.com" }, undefined],
  ["another host exempted", { HTTPS_PROXY: PROXY, NO_PROXY: "hub.com" }, "proxy.example.test:8080"],
  ["the host exempted in capitals", { HTTPS_PROXY: PROXY, NO_PROXY: "API.GitHub.com" }, undefined],
  ["the host exempted on its port", { HTTPS_PROXY: PROXY, NO_PROXY: `${HOST}:443` }, undefined],
  [
    "the host exempted on another port",
    { HTTPS_PROXY: PROXY, NO_PROXY: `${HOST}:80` },
    "proxy.example.test:8080",
  ],
  ["a list with spaces", { HTTPS_PROXY: PROXY, NO_PROXY: `x.test ${HOST}` }, undefined],
  [
    "no_proxy before NO_PROXY",
    { HTTPS_PROXY: PROXY, no_proxy: "x.test", NO_PROXY: HOST },
    "proxy.example.test:8080",
  ],
  ["an empty no_proxy", { HTTPS_PROXY: PROXY, no_proxy: "", NO_PROXY: HOST }, undefined],
  [
    "the lowercase name first",
    { HTTPS_PROXY: PROXY, https_proxy: "http://low.test:1" },
    "low.test:1",
  ],
  ["one of another kind for everything", { ALL_PROXY: "socks5://s.test:1" }, undefined],
  ["one for everything without a scheme", { ALL_PROXY: "p.test:1" }, "p.test:1"],
  [
    "extra certificates",
    { HTTPS_PROXY: PROXY, NODE_EXTRA_CA_CERTS: "/ca.pem" },
    "proxy.example.test:8080, with extra trusted certificates",
  ],
])("the proxy named to the assessor: %s", (_what, env, named) => {
  expect(connectorProxy([HOST], env)).toBe(named);
});

test.each([
  ["google-cloud", "logging.googleapis.com", "googleapis.com"],
  ["google-cloud", "oauth2.googleapis.com", ".googleapis.com"],
  ["aws", "iam.amazonaws.com", "amazonaws.com"],
  ["aws", "ap-southeast-2.amazonaws.com", "*.amazonaws.com"],
  ["azure", "management.azure.com", "management.azure.com login.microsoftonline.com"],
  ["azure", "login.microsoftonline.com", "azure.com,microsoftonline.com"],
] as const)(
  "%s names the proxy when only %s is exempt, and not when %s is",
  (from, some, every) => {
    const named = (exempt: string) =>
      connectorProxy(CLOUD_HOSTS[from].all, { HTTPS_PROXY: PROXY, NO_PROXY: exempt });
    expect(named(some)).toBe("proxy.example.test:8080");
    expect(named(every)).toBeUndefined();
  },
);
