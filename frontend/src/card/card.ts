/**
 * <hockey-match-card>: live score while a game is on, next fixture otherwise.
 *
 * Visual language borrowed from shl-card: two faded club badges bleeding off
 * the top corners, the badges again either side of a centred detail column.
 * A tap on anything in it opens the dialog, which is its own element; this
 * one owns the controller every part is drawn from.
 */

import { html, LitElement, nothing, type PropertyValues } from "lit";
import { onActivate } from "../base";
import { DEFAULTS } from "../constants";
import type { Ctx, Sources } from "../context";
import { HockeyController } from "../controller";
import { cardStyles, phoneDialogStyles } from "../styles";
import { findTeams } from "../teams";
import { localeOf } from "../time";
import type { CardConfig, HassEntity, HomeAssistant, Row } from "../types";
import { badge } from "../parts/common";
import { compactFace, compactStyles } from "./compact";
import {
  barButtons,
  footer,
  nextGameOf,
  lastGoal,
  liveMiddle,
  nextMiddle,
  resultIsRecent,
  resultMiddle,
  sideButton,
} from "./face";

export class HockeyMatchCard extends LitElement {
  declare hass: HomeAssistant;
  protected declare _config: CardConfig;
  /** How far the face has been swiped from the game it would show by itself,
   *  pinned to that game: a new game resets it. */
  protected declare _offset: { key: string; n: number } | null;
  /** The games after the next one, read once a swipe goes looking for them. */
  protected declare _upcoming: Row[] | null;
  private _upcomingAt = 0;
  private _swipe: { x: number; y: number; id: number } | null = null;
  /** The reload offered while the sensor is unavailable: under way, or why it
   *  was refused. */
  protected declare _reload: "busy" | { error: string } | null;

  readonly ctl = new HockeyController(this);

  static override properties = {
    hass: { attribute: false },
    _config: { state: true },
    _offset: { state: true },
    _upcoming: { state: true },
    _reload: { state: true },
  };

  static override styles = [cardStyles, phoneDialogStyles, compactStyles];

  static getConfigElement(): HTMLElement {
    return document.createElement("hockey-match-card-editor");
  }

  static getStubConfig(hass: HomeAssistant): CardConfig {
    return {
      type: "custom:hockey-match-card",
      team: findTeams(hass)[0]?.team ?? "",
    };
  }

  /** The configuration the controller reads, defaults filled in. */
  get cardConfig(): CardConfig {
    return this._config;
  }

  setConfig(config: CardConfig): void {
    if (!config?.team && !config?.live_entity && !config?.next_entity) {
      throw new Error("Pick a team");
    }
    this._config = { ...DEFAULTS, ...config };
  }

  getCardSize(): number {
    return this._config?.compact ? 1 : 5;
  }

  getGridOptions() {
    return this._config?.compact
      ? { rows: 1, columns: 12, min_rows: 1, min_columns: 6 }
      : { rows: 4, columns: 12, min_rows: 3, min_columns: 6 };
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.ctl.stopLive();
  }

  protected override willUpdate(changed: PropertyValues): void {
    // Found once per render: the answer walks the whole entity registry, and
    // every part asks for it.
    if (this.hass && this._config) this.ctl.findIds();
    super.willUpdate(changed);
  }

  /** What every part is handed for this render. */
  protected makeCtx(sources: Sources): Ctx {
    return {
      hass: this.hass,
      config: this._config,
      ctl: this.ctl,
      locale: localeOf(this.hass),
      sources,
    };
  }

  protected dialog(ctx: Ctx) {
    return this.ctl.panel ? html`<hockey-dialog .ctx=${ctx}></hockey-dialog>` : nothing;
  }

  protected override render() {
    if (!this.hass || !this._config) return nothing;
    const { ctl } = this;
    const ids = ctl.ids;
    const live = ctl.state(ids.live);
    const next = ctl.state(ids.next);

    // The live sensor keeps the last final score on show between games, so
    // "is there data" is not the question - in_progress is.
    const isLive = live?.attributes?.in_progress === true;

    // After the whistle the result stays up for a while before the face
    // moves on to the next fixture.
    const holdHours = Number(this._config.result_hours ?? 6);
    const lastResult: Row | null = next?.attributes?.last_result ?? null;
    const recent = !isLive && resultIsRecent(lastResult, holdHours);
    const showResult = isLive || recent;

    // A held result is drawn from last_result on the next-game sensor, so the
    // live sensor is only the source while a game is actually being played.
    const source = isLive ? live : next;
    const showingHeldResult = showResult && !isLive && lastResult;

    // Kept for the dialog: on a phone it covers the card, so the same
    // buttons go along its bottom as tabs.
    const { buttons, sources } = barButtons({ config: this._config, ctl }, live, ids, showResult, next);
    const ctx = this.makeCtx(sources);

    if (!source) {
      return html`<ha-card class="pad">
        No entities found for ${this._config.team || "(no team set)"}
      </ha-card>`;
    }
    if (!showingHeldResult && (source.state === "unavailable" || source.state === "unknown")) {
      return this.unavailable(isLive);
    }

    const a = showingHeldResult ? (lastResult as Row) : (source.attributes ?? {});
    const slides = this.slides(isLive, showingHeldResult ? lastResult : null, next);
    if (this._config.compact) {
      // One row: no title, no footer; a held result goes back to the next
      // game on its own once result_hours is up.
      return html`<ha-card class="compact-card" @click=${this.tapAction}>
        ${compactFace(
          ctx,
          a,
          isLive ? "live" : showResult ? "result" : "next",
          live,
          next,
          lastResult,
          isLive || showResult ? null : nextGameOf(next),
        )}
        ${this.dialog(ctx)}
      </ha-card>`;
    }
    return html`
      <ha-card>
        ${this._config.title
          ? html`<div class="title"><span>${this._config.title}</span></div>`
          : nothing}
        <div
          class="card swipe"
          @click=${this.tapAction}
          @pointerdown=${this.swipeStart}
          @pointerup=${(e: PointerEvent) => this.swipeEnd(e, slides)}
          @pointercancel=${() => (this._swipe = null)}
        >
          ${slides.at === 0
            ? html`${badge(a.home_logo, "home-bg")} ${badge(a.away_logo, "away-bg")}
                <div class="content">
                  ${sideButton(ctx, a.home_code, a.home_team, a.home_logo)}
                  ${this.middle(
                    ctx,
                    isLive
                      ? liveMiddle(ctx, live!)
                      : showResult
                        ? resultMiddle(ctx, lastResult, live)
                        : nextMiddle(ctx, next),
                    isLive || showResult ? null : nextGameOf(next),
                  )}
                  ${sideButton(ctx, a.away_code, a.away_team, a.away_logo)}
                </div>
                ${isLive ? lastGoal(live!) : nothing}`
            : this.otherGame(ctx, slides.list[slides.index])}
        </div>
        ${footer(ctx, buttons)} ${this.dialog(ctx)}
      </ha-card>
    `;
  }

  // Between games the middle of the face is the next game, and a tap on it
  // opens that game's preview.
  private middle(ctx: Ctx, content: unknown, game: Row | null) {
    if (!game) return html`<div class="middle">${content}</div>`;
    const open = () => this.ctl.openPreview(game);
    return html`<div
      class="middle tappable"
      role="button"
      tabindex="0"
      title="Inför matchen"
      @click=${open}
      @keydown=${onActivate(open)}
    >
      ${content}
    </div>`;
  }

  // A failed read of the league leaves the sensor unavailable until the next
  // one, hours away; reloading the entry reads it again straight away. Only
  // an admin may reload an entry, so the refusal is shown as it comes.
  private unavailable(isLive: boolean) {
    const reload = async () => {
      this._reload = "busy";
      try {
        const entry = await this.ctl.configEntryId();
        if (!entry) throw new Error("Hittade inte integrationen");
        await this.hass.callService("homeassistant", "reload_config_entry", { entry_id: entry });
        this._reload = null;
      } catch (err) {
        this._reload = { error: (err as Error)?.message || String(err) };
      }
    };
    const busy = this._reload === "busy";
    const error = typeof this._reload === "object" ? this._reload?.error : null;
    return html`<ha-card class="pad unavailable">
      <div>${isLive ? "Livescore" : "Nästa match"} är inte tillgänglig</div>
      <button class="reload" ?disabled=${busy} @click=${reload}>
        ${busy ? "Laddar om…" : "Ladda om integrationen"}
      </button>
      ${error ? html`<div class="reload-error">${error}</div>` : nothing}
    </ha-card>`;
  }

  // ---- What a tap on the face opens ------------------------------------------
  //
  // By default the clubs open their pages and the game its own; tap_view sends
  // a tap anywhere on the face to one view instead, or nowhere.

  private tapAction = {
    capture: true,
    handleEvent: (e: Event) => {
      const view = String(this._config?.tap_view ?? "auto");
      if (view === "auto") return;
      e.stopPropagation();
      e.preventDefault();
      const ctl = this.ctl;
      switch (view) {
        case "none":
          return;
        case "table":
        case "schedule":
        case "stats":
          ctl.openTab(view);
          return;
        case "live":
          ctl.openTab("today");
          return;
        case "results":
          ctl.openBarButton("results");
          return;
        case "events": {
          const live = ctl.state(ctl.ids.live)?.attributes?.events;
          if (Array.isArray(live) && live.length) ctl.openBarButton("events");
          else ctl.openTab("table");
          return;
        }
        case "team": {
          const a = ctl.state(ctl.ids.next)?.attributes ?? {};
          const code = ctl.teamRef();
          const home = a.home_code === code;
          ctl.openTeamByCode(code, home ? a.home_team : a.away_team, home ? a.home_logo : a.away_logo);
          return;
        }
      }
    },
  };

  // ---- Swiping between games ------------------------------------------------
  //
  // The face shows one game by itself - the live one, a result just in, or
  // the next fixture. A swipe to the right goes back through the results the
  // next-game sensor keeps, one to the left on through the games after it,
  // which are read from the schedule the first time a swipe asks for them.

  /** Every game the face can be swiped to, oldest first, and where it is. */
  private slides(isLive: boolean, held: Row | null, next: HassEntity | undefined) {
    const recent: Row[] = Array.isArray(next?.attributes?.recent_results)
      ? next!.attributes.recent_results
      : [];
    const home = isLive ? "live" : held ? `r:${held.game_id ?? held.start}` : `n:${next?.state}`;
    const upcomingGame = nextGameOf(next);
    // The game the face would show by itself, as a start time to sort by.
    const pivot = isLive
      ? new Date(this.ctl.state(this.ctl.ids.live)?.attributes?.game_start ?? Date.now()).getTime()
      : held
        ? new Date(held.start).getTime()
        : new Date(next?.state ?? Date.now()).getTime();
    const past = recent
      .filter((r) => new Date(r.start).getTime() < pivot)
      .sort((x, y) => new Date(x.start).getTime() - new Date(y.start).getTime())
      .map((row) => ({ kind: "result" as const, row }));
    const later: { kind: "next"; row: Row }[] = [];
    if (upcomingGame && new Date(upcomingGame.start).getTime() > pivot) {
      later.push({ kind: "next", row: upcomingGame });
    }
    const seen = new Set(later.map((s) => s.row.game_id));
    for (const row of this._upcoming ?? []) {
      if (seen.has(row.game_id) || !(new Date(row.start).getTime() > pivot)) continue;
      later.push({ kind: "next", row });
    }
    const list: ({ kind: "home" } | { kind: "result" | "next"; row: Row })[] = [
      ...past,
      { kind: "home" },
      ...later,
    ];
    const zero = past.length;
    const n = this._offset?.key === home ? this._offset.n : 0;
    const index = Math.max(0, Math.min(list.length - 1, zero + n));
    return { list, index, at: index - zero, home, zero };
  }

  private swipeStart = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    this._swipe = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };

  private swipeEnd(e: PointerEvent, slides: ReturnType<HockeyMatchCard["slides"]>) {
    const start = this._swipe;
    this._swipe = null;
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    // A swipe is not also a tap on whatever it started on.
    const swallow = (ev: Event) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    this.renderRoot.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => this.renderRoot.removeEventListener("click", swallow, { capture: true }), 0);
    this.step(dx < 0 ? 1 : -1, slides);
  }

  private step(by: number, slides: ReturnType<HockeyMatchCard["slides"]>) {
    const target = slides.index + by;
    if (by > 0 && target >= slides.list.length - 1) this.loadUpcoming();
    if (target < 0 || target >= slides.list.length) return;
    this._offset = { key: slides.home, n: target - slides.zero };
  }

  // The rest of the season is not needed for this; six games are plenty, and
  // they are read again at most once an hour.
  private async loadUpcoming() {
    if (Date.now() - this._upcomingAt < 3600e3) return;
    this._upcomingAt = Date.now();
    try {
      const data = await this.ctl.ask("get_schedule", { team: this.ctl.teamRef(), limit: 8 });
      const now = Date.now();
      this._upcoming = (data?.games ?? []).filter(
        (g: Row) => g.state === "pre-game" && new Date(g.start).getTime() > now,
      );
    } catch (err) {
      this._upcomingAt = 0;
    }
  }

  private otherGame(ctx: Ctx, slide: { kind: "result" | "next"; row: Row } | any) {
    const row: Row = slide.row;
    const homeLogo = row.home_logo ?? this.ctl.crestOf(row.home_code, row.home_team);
    const awayLogo = row.away_logo ?? this.ctl.crestOf(row.away_code, row.away_team);
    const played = slide.kind === "result";
    const open = played
      ? () => {
          this.ctl.openBarButton("results");
          this.ctl.loadRecap(row);
        }
      : () => this.ctl.openPreview(row);
    const fake = { state: row.start, attributes: row } as unknown as HassEntity;
    return html`
      ${badge(homeLogo, "home-bg")} ${badge(awayLogo, "away-bg")}
      <div class="content">
        ${sideButton(ctx, row.home_code, row.home_team, homeLogo ?? undefined)}
        <div
          class="middle tappable"
          role="button"
          tabindex="0"
          title=${played ? "Matchen" : "Inför matchen"}
          @click=${open}
          @keydown=${onActivate(open)}
        >
          ${played ? resultMiddle(ctx, row, undefined) : nextMiddle(ctx, fake)}
        </div>
        ${sideButton(ctx, row.away_code, row.away_team, awayLogo ?? undefined)}
      </div>
    `;
  }
}
