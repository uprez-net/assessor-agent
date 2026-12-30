import { expect, test } from "bun:test";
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
  [
    "extra certificates",
    { HTTPS_PROXY: PROXY, NODE_EXTRA_CA_CERTS: "/ca.pem" },
    "proxy.example.test:8080, with extra trusted certificates",
  ],
])("the proxy named to the assessor: %s", (_what, env, named) => {
  expect(connectorProxy(HOST, env)).toBe(named);
});
