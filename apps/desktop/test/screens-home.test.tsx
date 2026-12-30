import { describe, expect, test } from "bun:test";
import { EngagementId, LOCAL_PROVIDERS, MIN_PASSPHRASE_LENGTH } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { createdOf, HomeScreen } from "#src/screens/home/HomeScreen.tsx";
import { NewEngagement } from "#src/screens/home/NewEngagement.tsx";
import {
  EMPTY_FORM,
  formProblems,
  initOptionsOf,
  pinnedHost,
  providerAsk,
  providersFor,
  withClassification,
  withProvider,
  withRelease,
} from "#src/screens/home/new-engagement.ts";
import { AppContext } from "#src/shell/context.ts";
import { AppController } from "#src/state/controller.ts";
import { fakeTransport, memoryStorage } from "./support.ts";

const ID = EngagementId.parse("01a296a5-65be-77f4-8108-b822e0599c1d");

describe("the new engagement wizard", () => {
  test("hosted providers are offered for NC only, and a stale choice is dropped", () => {
    expect(providersFor("NC")).toContain("openai");
    for (const c of ["OS", "P", "S", "TS"] as const)
      expect(providersFor(c)).toEqual(LOCAL_PROVIDERS);
    expect(
      withClassification({ ...EMPTY_FORM, classification: "NC", provider: "anthropic" }, "P")
        .provider,
    ).toBe("llama-cpp");
    expect(withClassification({ ...EMPTY_FORM, provider: "ollama" }, "P").provider).toBe("ollama");
    expect(
      formProblems({ ...EMPTY_FORM, classification: "OS", provider: "openai" }).provider,
    ).toContain("only for NC");
  });
  test("the passphrase rule is aa init's, counted in code points", () => {
    const short = "é".repeat(MIN_PASSPHRASE_LENGTH - 1);
    expect(
      formProblems({ ...EMPTY_FORM, name: "N", passphrase: short, repeat: short }).passphrase,
    ).toBeDefined();
    const good = "x".repeat(MIN_PASSPHRASE_LENGTH);
    expect(
      formProblems({ ...EMPTY_FORM, name: "N", passphrase: good, repeat: `${good}y` }).repeat,
    ).toBeDefined();
    expect(formProblems({ ...EMPTY_FORM, name: "N", passphrase: good, repeat: good })).toEqual({});
  });
  test("the options sent are aa init's; the passphrase is never among them", () => {
    const options = initOptionsOf({
      ...EMPTY_FORM,
      name: " N ",
      passphrase: "secret",
      repeat: "secret",
    });
    expect(options).toEqual({
      name: "N",
      class: "OS",
      provider: "llama-cpp",
      endpoint: "http://127.0.0.1:8080/v1",
      recovery: true,
    });
    expect(JSON.stringify(options)).not.toContain("secret");
  });
});

const GOOD = "x".repeat(MIN_PASSPHRASE_LENGTH);
const READY = { ...EMPTY_FORM, name: "N", passphrase: GOOD, repeat: GOOD };

describe("the wizard asks only the address the provider needs (#256)", () => {
  test("each provider's kind", () => {
    for (const p of ["llama-cpp", "ollama", "vllm"] as const) expect(providerAsk(p)).toBe("local");
    for (const p of ["openai", "anthropic", "gemini", "openrouter"] as const) {
      expect(providerAsk(p)).toBe("pinned");
      expect(pinnedHost(p)).toMatch(/\./);
    }
    expect(providerAsk("openai-compatible")).toBe("baseUrl");
    expect(pinnedHost("openai-compatible")).toBeUndefined();
  });
  test("a local provider's usual address is filled in, and a typed one is kept", () => {
    expect(withProvider(READY, "ollama").endpoint).toBe("http://127.0.0.1:11434/v1");
    const typed = { ...READY, endpoint: "http://10.0.0.5:8080/v1" };
    expect(withProvider(typed, "vllm").endpoint).toBe("http://10.0.0.5:8080/v1");
  });
  test("a local provider sends its address and the LAN choice, never a key variable", () => {
    const form = { ...withProvider(READY, "ollama"), insecureLan: true, keyEnv: "K" };
    expect(formProblems(form)).toEqual({});
    expect(initOptionsOf(form)).toEqual({
      name: "N",
      class: "OS",
      provider: "ollama",
      endpoint: "http://127.0.0.1:11434/v1",
      insecureLan: true,
      recovery: true,
    });
    expect(formProblems({ ...form, endpoint: "ftp://x" }).endpoint).toBeDefined();
  });
  test("a pinned hosted provider sends no address at all", () => {
    for (const p of ["openai", "anthropic", "gemini", "openrouter"] as const) {
      const form = withProvider({ ...READY, classification: "NC", insecureLan: true }, p);
      expect(form.endpoint).toBe("");
      expect(formProblems(form)).toEqual({});
      const options = initOptionsOf({ ...form, model: "m-1", keyEnv: "SYNTHETIC_KEY" });
      expect(options).toEqual({
        name: "N",
        class: "NC",
        provider: p,
        model: "m-1",
        keyEnv: "SYNTHETIC_KEY",
        recovery: true,
      });
      expect(options).not.toHaveProperty("endpoint");
      expect(options).not.toHaveProperty("baseUrl");
    }
  });
  test("openai-compatible requires its base URL, checked like --base-url, and sends it", () => {
    const form = withProvider({ ...READY, classification: "NC" }, "openai-compatible");
    expect(formProblems(form).baseUrl).toBeDefined();
    expect(formProblems({ ...form, baseUrl: "https://u:p@x.test/v1" }).baseUrl).toBeDefined();
    const ok = { ...form, baseUrl: " https://models.example.test/v1 " };
    expect(formProblems(ok)).toEqual({});
    expect(initOptionsOf(ok)).toEqual({
      name: "N",
      class: "NC",
      provider: "openai-compatible",
      baseUrl: "https://models.example.test/v1",
      recovery: true,
    });
  });
  test("openai-compatible on a LAN host keeps and sends the LAN choice, as --insecure-lan", () => {
    const nc = { ...READY, classification: "NC" as const, insecureLan: true };
    const form = withProvider(nc, "openai-compatible");
    expect(form.insecureLan).toBe(true);
    const lan = { ...form, baseUrl: "http://10.0.0.5:8080/v1" };
    expect(formProblems(lan)).toEqual({});
    expect(initOptionsOf(lan)).toEqual({
      name: "N",
      class: "NC",
      provider: "openai-compatible",
      insecureLan: true,
      baseUrl: "http://10.0.0.5:8080/v1",
      recovery: true,
    });
    expect(initOptionsOf({ ...lan, insecureLan: false })).not.toHaveProperty("insecureLan");
  });
  test("a bad model name or key variable is caught before sending", () => {
    expect(formProblems({ ...READY, model: "has space" }).model).toBeDefined();
    expect(formProblems({ ...READY, keyEnv: "lower-case" }).keyEnv).toBeDefined();
  });
  test("the form asks name, classification and provider before any address", () => {
    const html = renderToStaticMarkup(
      <NewEngagement busy={false} releases={[]} onCreate={() => {}} onClose={() => {}} />,
    );
    const at = (text: string) => html.indexOf(text);
    expect(at("Engagement name")).toBeLessThan(at("System classification"));
    expect(at("System classification")).toBeLessThan(at("Chat provider"));
    expect(at("Chat provider")).toBeLessThan(at("Local model server address"));
    expect(html).toContain("More options");
    expect(html).not.toContain("Model server base URL");
    expect(html).not.toContain("Provider base URL");
  });
  test("the ISM release is a list of the bundled ones, the newest chosen and sent (#304)", () => {
    const html = renderToStaticMarkup(
      <NewEngagement
        busy={false}
        releases={["2000.01", "2000.06"]}
        onCreate={() => {}}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('<option value="2000.06" selected="">2000.06 (newest)</option>');
    expect(html).toContain('<option value="2000.01">2000.01</option>');
    expect(html.indexOf("System classification")).toBeLessThan(html.indexOf("ISM release"));
    expect(initOptionsOf({ ...READY, ism: "2000.06" }).ism).toBe("2000.06");
  });
  test("a release list that arrives after the form opened still sets the newest", () => {
    expect(withRelease(READY, []).ism).toBe("");
    expect(withRelease(READY, ["2000.01", "2000.06"]).ism).toBe("2000.06");
    const chosen = { ...READY, ism: "2000.01" };
    expect(withRelease(chosen, ["2000.01", "2000.06"]).ism).toBe("2000.01");
  });
  test("with no bundled release the form leaves it to the engine's question", () => {
    const html = renderToStaticMarkup(
      <NewEngagement busy={false} releases={[]} onCreate={() => {}} onClose={() => {}} />,
    );
    expect(html).not.toContain("ISM release");
    expect(initOptionsOf(READY)).not.toHaveProperty("ism");
  });
  test("the created engagement's id and recovery code come from aa init's result", () => {
    const reply = {
      events: [
        {
          event: "result",
          actionId: "init",
          title: "New engagement",
          data: { engagementId: ID, recoveryCode: "AAAA-BBBB" },
        },
      ],
      errors: [],
    } as never;
    expect(createdOf(reply)).toEqual({ id: ID, code: "AAAA-BBBB" });
    expect(createdOf({ events: [], errors: [] })).toBeNull();
  });
});

describe("home", () => {
  test("with no engagement, one button creates the first", () => {
    const app = new AppController(fakeTransport(), memoryStorage());
    const html = renderToStaticMarkup(
      <AppContext.Provider value={app}>
        <HomeScreen />
      </AppContext.Provider>,
    );
    expect(html).toContain("Create your first engagement");
  });
  test("engagements are listed with classification, ISM release and the day made", () => {
    const app = new AppController(fakeTransport(), memoryStorage());
    app.ui.set((ui) => ({
      ...ui,
      engagements: [
        {
          id: ID,
          classification: "P",
          ismVersion: "2000.06",
          createdAt: "2026-12-20T01:02:03Z",
          readable: true,
        },
      ],
    }));
    const html = renderToStaticMarkup(
      <AppContext.Provider value={app}>
        <HomeScreen />
      </AppContext.Provider>,
    );
    expect(html).toContain("01a296a5");
    expect(html).toContain(">P<");
    expect(html).toContain("2026-12-20");
  });
});
