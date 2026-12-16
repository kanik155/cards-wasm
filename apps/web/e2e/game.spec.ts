import { expect, test, type Page } from "@playwright/test";

interface DebugAction {
  type: string;
  cards?: string[];
}

interface DebugSnapshot {
  awaiting: { actions: DebugAction[] } | null;
  selected: string[];
  view: { zones: Record<string, { visible: boolean; cards?: string[] }> };
  result: unknown;
  summary: unknown;
  log: unknown[];
}

declare global {
  interface Window {
    __cards?: {
      session: {
        getSnapshot(): DebugSnapshot;
        submit(action: DebugAction): void;
        continueSummary(): void;
        record: { actions: unknown[] };
      };
      renderer?: {
        cardScreenPoint(card: string): { x: number; y: number } | null;
      };
    };
  }
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

async function waitForHumanTurn(page: Page): Promise<DebugSnapshot> {
  await page.waitForFunction(() => window.__cards?.session.getSnapshot().awaiting !== null, undefined, { timeout: 120_000 });
  return page.evaluate(() => window.__cards?.session.getSnapshot() as DebugSnapshot);
}

// 手札の札を Canvas 上でクリックする。位置は描画に聞き、ほかの札に隠れていない所を押す
async function clickHandCard(page: Page, card: string): Promise<void> {
  await page.waitForFunction(() => window.__cards?.renderer !== undefined);
  const point = await page.evaluate((id) => window.__cards?.renderer?.cardScreenPoint(id) ?? null, card);
  if (!point) throw new Error(`card not found: ${card}`);
  await page.mouse.click(point.x, point.y);
}

// これまでに進んだ手数
function playedCount(page: Page): Promise<number> {
  return page.evaluate(() => window.__cards?.session.record.actions.length ?? 0);
}

// 保存を消して、CPU は「よわい」、演出なし、音なしの設定にしておく
// 画面は起動時に今の設定を保存するので、起動し終わる（タイトルが出る）のを待ってから書く。先に書くと既定の設定で上書きされる
async function seedSettings(page: Page, game: { playerCount: number; options: Record<string, number> }): Promise<void> {
  await page.getByRole("button", { name: "あそぶ" }).waitFor();
  await page.evaluate((daifugo) => {
    localStorage.clear();
    const settings = { gameId: "daifugo", games: { daifugo }, level: "weak", speed: "instant", sound: false, bgm: false };
    localStorage.setItem("cards.settings.v1", JSON.stringify(settings));
  }, game);
}

// タイトルから世界に入り、ゲームを選んで始める
async function startGame(page: Page, name: RegExp): Promise<void> {
  await page.getByRole("button", { name: "あそぶ" }).click();
  await page.getByRole("button", { name }).click();
  await page.getByRole("button", { name: "はじめる" }).click();
}

const startDaifugo = (page: Page) => startGame(page, /大富豪/);

test("タイトルから始めて、手札をクリックして出せる", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/?debug");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/?debug");
  await startDaifugo(page);

  // 出せる札がある番まで、パスだけの番はパスで進める
  for (let turn = 0; turn < 30; turn++) {
    const snap = await waitForHumanTurn(page);
    const cardAction = snap.awaiting?.actions.find((action) => Array.isArray(action.cards));
    if (!cardAction?.cards) {
      await page.getByRole("button", { name: "パス" }).click();
      continue;
    }
    // 組になる札はまとめて選ばれることがあるので、まだ選ばれていない札だけを押す
    for (const card of cardAction.cards) {
      const selected = await page.evaluate(() => window.__cards?.session.getSnapshot().selected ?? []);
      if (!selected.includes(card)) await clickHandCard(page, card);
    }
    const label = { play: "出す", give: "渡す", discard: "捨てる" }[cardAction.type] ?? "出す";
    const before = await playedCount(page);
    const button = page.getByRole("button", { name: label, exact: true });
    await expect(button).toBeEnabled();
    await button.click();
    // 同じ札で複数の出し方があるときは選択肢が出る
    const chooser = page.locator(".chooser .btn-choice").first();
    if (await chooser.isVisible().catch(() => false)) await chooser.click();
    await page.waitForFunction((n) => (window.__cards?.session.record.actions.length ?? 0) > n, before);
    break;
  }
  expect(errors).toEqual([]);
});

// CPU の作業スレッドが WASM を読み込み終わる前に最初の依頼が届いても、捨てられずに返ってくる
test("CPU が先手でも、対局を始めてすぐの CPU の手が返ってくる", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/?debug");
  await seedSettings(page, { playerCount: 4, options: {} });
  // WASM の取得を遅らせ、作業スレッドが読み込み中のうちに最初の依頼が届く状況を作る
  await page.context().route("**/daifugo*.wasm", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  // 先手は配りで決まるので、CPU が先手の対局を引くまで始め直す
  for (let attempt = 0; attempt < 8; attempt++) {
    await page.goto("/?debug");
    await startDaifugo(page);
    await page.waitForFunction(() => window.__cards?.session.getSnapshot().awaiting !== null, undefined, { timeout: 30_000 });
    if ((await playedCount(page)) > 0) {
      expect(errors).toEqual([]);
      return;
    }
  }
  throw new Error("CPU が先手の対局を引けなかった");
});

test("全員 CPU で最後まで遊べる", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/?auto&rounds=2&seed=e2e");
  await expect(page.getByText("最終結果")).toBeVisible({ timeout: 150_000 });
  expect(errors).toEqual([]);
});

test("再読み込みしても続きから遊べ、終わるとリプレイと戦績が残る", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/?debug");
  await seedSettings(page, { playerCount: 3, options: { rounds: 1 } });
  await page.goto("/?debug");
  await startDaifugo(page);
  await waitForHumanTurn(page);
  await page.evaluate(() => {
    const session = window.__cards?.session;
    const action = session?.getSnapshot().awaiting?.actions[0];
    if (session && action) session.submit(action);
  });
  await page.waitForFunction(() => (window.__cards?.session.record.actions.length ?? 0) > 1);
  const played = await playedCount(page);

  await page.reload();
  await page.getByRole("button", { name: "続きから" }).click();
  await page.waitForFunction((n) => (window.__cards?.session.record.actions.length ?? 0) >= n, played);

  // 人間の番は先頭の合法手で進め、ラウンドの結果は「次へ」で閉じて、最後まで遊ぶ
  await page.evaluate(async () => {
    for (let i = 0; i < 2000; i++) {
      const session = window.__cards?.session;
      const snap = session?.getSnapshot();
      if (!session || !snap || snap.result) return;
      if (snap.summary) session.continueSummary();
      const action = snap.awaiting?.actions[0];
      if (action) session.submit(action);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  });
  await expect(page.getByText("最終結果")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "タイトルへ" }).click();
  await expect(page.getByRole("button", { name: "続きから" })).toHaveCount(0);

  await page.getByRole("button", { name: "戦績" }).click();
  await expect(page.locator(".stats-table tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "もどる" }).click();

  await page.getByRole("button", { name: "リプレイ" }).click();
  await page.getByRole("button", { name: "見る" }).first().click();
  await expect(page.locator(".replay-step")).toContainText("0 /");
  await page.getByRole("button", { name: "1手進む" }).click();
  await expect(page.locator(".replay-step")).toContainText("1 /");
  expect(errors).toEqual([]);
});

test("七並べも全員 CPU で最後まで遊べる", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/?auto&game=sevens&rounds=1&seed=e2e");
  await expect(page.getByText("最終結果")).toBeVisible({ timeout: 150_000 });
  expect(errors).toEqual([]);
});

test("七並べを選んで始め、場に並べられる札をクリックして出せる", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/?debug");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/?debug");
  await startGame(page, /七並べ/);
  const snap = await waitForHumanTurn(page);
  const action = snap.awaiting?.actions.find((a) => Array.isArray(a.cards));
  const before = await playedCount(page);
  if (action?.cards?.[0]) {
    await clickHandCard(page, action.cards[0]);
    await page.getByRole("button", { name: "出す", exact: true }).click();
  } else {
    await page.getByRole("button", { name: "パス" }).click();
  }
  await page.waitForFunction((n) => (window.__cards?.session.record.actions.length ?? 0) > n, before);
  expect(errors).toEqual([]);
});
