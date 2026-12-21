import { describe, expect, test } from "bun:test";
import { EngagementId, MIN_PASSPHRASE_LENGTH } from "@aa/core";
import { renderToStaticMarkup } from "react-dom/server";
import { createdOf, HomeScreen } from "#src/screens/home/HomeScreen.tsx";
import {
  EMPTY_FORM,
  formProblems,
  initOptionsOf,
  keptProvider,
  LOCAL_PROVIDERS,
  providersFor,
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
    expect(keptProvider("P", "anthropic")).toBe("");
    expect(keptProvider("P", "ollama")).toBe("ollama");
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
      endpoint: "",
      passphrase: "secret",
      repeat: "secret",
    });
    expect(options).toEqual({ name: "N", class: "OS", recovery: true });
    expect(JSON.stringify(options)).not.toContain("secret");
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
