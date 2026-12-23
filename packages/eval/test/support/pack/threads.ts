/**
 * Email in the shapes real exports take (#271, #274), all synthetic and plain ASCII: a reply
 * thread of four messages, each quoting the ones before; a message with an HTML body only; a
 * plain part that only says to view the message in a browser beside the real HTML part, under an
 * encoded-word subject; and a forward with the testers' summary attached. The rules the parser keeps for them are
 * tested in @aa/parse; here they give the ask evaluation questions whose answers sit in a thread
 * or an HTML part.
 */
import { labelOf, mailDate, type PackFile } from "./formats.ts";
import { BANNER, DOMAIN, emailOf, PEOPLE, type Person } from "./org.ts";

const address = (person: Person) => `${person.name} <${emailOf(person.name)}>`;
const encoder = new TextEncoder();

interface Raw {
  readonly path: string;
  readonly title: string;
  readonly headers: readonly string[];
  /** The body after the headers' blank line, as sent (MIME parts included). */
  readonly body: readonly string[];
  /** What the message says, for quotes and the synthetic checks. */
  readonly text: readonly string[];
}

function rawMail(raw: Raw): PackFile {
  const message = [...raw.headers, "MIME-Version: 1.0", ...raw.body, ""].join("\r\n");
  return {
    label: labelOf({ path: raw.path, kind: "email", title: raw.title }),
    text: `${[...raw.headers, "", ...raw.text].join("\n")}\n`,
    build: () => encoder.encode(message),
  };
}

const id = (slug: string) => `<${slug}@${DOMAIN}>`;

export const PATCH_WINDOW_CONFIRMED =
  "Confirmed: the November patch window is now Saturday 14 November 2026, 22:00 to 03:00. Change CHG-2026-1188 is approved.";
export const PATCH_WINDOW_ORIGINAL =
  "The November patch window is scheduled for Saturday 7 November 2026, 22:00 to 02:00.";

const THREAD = ["thread-1028", "thread-1102", "thread-1103"].map(id);
const threadLines = [
  BANNER,
  "",
  PATCH_WINDOW_CONFIRMED,
  "",
  `Regards, ${PEOPLE.opsManager.name}`,
  "",
  `On Tue, 3 Nov 2026 at 16:05, ${address(PEOPLE.ciso)} wrote:`,
  "> Approved, provided the database team is on call for the whole window.",
  ">",
  `> On Mon, 2 Nov 2026 at 11:20, ${address(PEOPLE.seniorAdmin)} wrote:`,
  ">> The vendor hotfix needs a reboot of db-01 to db-06, so I propose moving the window to Saturday 14 November.",
  ">>",
  `>> On Wed, 28 Oct 2026 at 09:00, ${address(PEOPLE.opsManager)} wrote:`,
  `>>> ${PATCH_WINDOW_ORIGINAL}`,
];

const patchThread = rawMail({
  path: "mail/2026-11-04-re-november-patch-window.eml",
  title: "Re: Re: Re: November patch window",
  headers: [
    `From: ${address(PEOPLE.opsManager)}`,
    `To: ${address(PEOPLE.ciso)}, ${address(PEOPLE.seniorAdmin)}`,
    "Subject: Re: Re: Re: November patch window",
    `Date: ${mailDate("2026-11-04T08:45")}`,
    `Message-ID: ${id("thread-1104")}`,
    `In-Reply-To: ${THREAD[2]}`,
    `References: ${THREAD.join(" ")}`,
  ],
  body: ["Content-Type: text/plain; charset=us-ascii", "", ...threadLines],
  text: threadLines,
});

export const DMARC_REJECT =
  "The DMARC policy for qss.example was changed from quarantine to reject on 30 October 2026.";
const dmarcHtml = [
  "<html><body>",
  `<p>${BANNER}</p>`,
  `<p>${DMARC_REJECT}</p>`,
  "<p>Aggregate reports go to the security analyst mailbox every day.</p>",
  `<p>Regards, ${PEOPLE.analyst.name}</p>`,
  "</body></html>",
];

const dmarcHtmlOnly = rawMail({
  path: "mail/2026-10-30-dmarc-policy-reject.eml",
  title: "DMARC policy now set to reject",
  headers: [
    `From: ${address(PEOPLE.analyst)}`,
    `To: ${address(PEOPLE.ciso)}`,
    "Subject: DMARC policy now set to reject",
    `Date: ${mailDate("2026-10-30T15:10")}`,
    `Message-ID: ${id("dmarc-1030")}`,
  ],
  body: ["Content-Type: text/html; charset=us-ascii", "", ...dmarcHtml],
  text: dmarcHtml,
});

export const SCAN_CRITICALS =
  "The November 2026 authenticated scan found 2 critical vulnerabilities, both on web-03.";
export const SCAN_REMEDIATION = "Remediation of both is due by 20 November 2026.";
const scanStub = [BANNER, "", "This message is best viewed in a browser. View it online."];
const scanHtml = [
  "<html><body>",
  `<p>${BANNER}</p>`,
  `<p>${SCAN_CRITICALS}</p>`,
  `<p>${SCAN_REMEDIATION}</p>`,
  "</body></html>",
];

const scanAlternative = rawMail({
  path: "mail/2026-11-05-vulnerability-scan-summary.eml",
  title: "Vulnerability scan summary for November 2026",
  headers: [
    "From: Scan platform <scan-platform@qss.example>",
    `To: ${address(PEOPLE.analyst)}`,
    "Subject: =?UTF-8?Q?Vulnerability_scan_summary_for_November_2026?=",
    `Date: ${mailDate("2026-11-05T06:30")}`,
    `Message-ID: ${id("scan-1105")}`,
  ],
  body: [
    'Content-Type: multipart/alternative; boundary="alt-1105"',
    "",
    "--alt-1105",
    "Content-Type: text/plain; charset=us-ascii",
    "",
    ...scanStub,
    "--alt-1105",
    "Content-Type: text/html; charset=us-ascii",
    "",
    ...scanHtml,
    "--alt-1105--",
  ],
  text: [...scanStub, ...scanHtml],
});

export const PENTEST_SUMMARY =
  "The external penetration test ran from 26 October to 6 November 2026. No critical findings were raised; three medium findings were raised and two are already fixed.";
export const PENTEST_OPEN_FINDING =
  "Open medium finding M-02: TLS 1.0 is still enabled on reports.qss.example, fix due 30 November 2026.";
// A text attachment: a PDF's cross-reference offsets read as long numbers to the pack's checks.
const pentestSummary = [BANNER, "Penetration test summary 2026", PENTEST_OPEN_FINDING, ""].join(
  "\n",
);
const forwardLines = [
  BANNER,
  "",
  "Forwarding the testers' summary for the assessors; their summary is attached.",
  "",
  "---------- Forwarded message ---------",
  "From: Lead Tester <lead.tester@redteam.example>",
  "Date: Mon, 9 Nov 2026 at 10:00",
  "Subject: Penetration test summary 2026",
  `To: ${address(PEOPLE.owner)}`,
  "",
  PENTEST_SUMMARY,
];

const pentestForward = rawMail({
  path: "mail/2026-11-10-fwd-penetration-test-summary.eml",
  title: "Fwd: Penetration test summary 2026",
  headers: [
    `From: ${address(PEOPLE.owner)}`,
    `To: ${address(PEOPLE.ciso)}`,
    "Subject: Fwd: Penetration test summary 2026",
    `Date: ${mailDate("2026-11-10T09:15")}`,
    `Message-ID: ${id("pentest-1110")}`,
  ],
  body: [
    'Content-Type: multipart/mixed; boundary="mix-1110"',
    "",
    "--mix-1110",
    "Content-Type: text/plain; charset=us-ascii",
    "",
    ...forwardLines,
    "--mix-1110",
    'Content-Type: text/plain; charset=us-ascii; name="penetration-test-summary.txt"',
    'Content-Disposition: attachment; filename="penetration-test-summary.txt"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(pentestSummary).toString("base64"),
    "--mix-1110--",
  ],
  text: [...forwardLines, BANNER, "Penetration test summary 2026", PENTEST_OPEN_FINDING],
});

export const THREAD_FILES: readonly PackFile[] = [
  patchThread,
  dmarcHtmlOnly,
  scanAlternative,
  pentestForward,
];
