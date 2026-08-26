/**
 * Actions this demo needs and the tool has no business knowing about. Every key here becomes a
 * verb usable in scenes.yaml, and is reported in dryrun.json like any built-in.
 *
 * Each receives (ctx, action, value). See docs/extending.md.
 */
export default {
  /** Waits until the article body has real prose in it, not just the skeleton Wikipedia paints first. */
  async waitForArticle(ctx, action) {
    const minWords = action.minWords ?? 50;
    await ctx.page.waitForFunction(
      (min) =>
        (document.querySelector("#mw-content-text")?.innerText ?? "")
          .split(/\s+/)
          .length > min,
      minWords,
      { timeout: action.timeout ?? 15000 },
    );
  },
};
