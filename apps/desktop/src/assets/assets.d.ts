/** Images bundled into the webview by Bun.build: their path under the app's own origin. */
declare module "*.png" {
  const path: string;
  export default path;
}
