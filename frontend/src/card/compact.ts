/**
 * The card's compact face: one row, the home club on the left, the time or
 * the score in the middle, the away club on the right. Same data and the
 * same dialog as the full face, without the details and the buttons.
 */

import { css, html, nothing } from "lit";
import { onActivate } from "../base";
import { DATE, DECIDED_IN, WEEKDAY } from "../constants";
import type { Ctx } from "../context";
import type { HassEntity, Row } from "../types";
import { relativeDay, timeFormat } from "../time";
import { badge } from "../parts/common";

function side(ctx: Ctx, where: "home" | "away", code?: string, name?: string, logo?: string) {
  const inner = html`${badge(logo, "c-crest")}<span class="c-name">${name ?? ""}</span>`;
  if (!code) return html`<div class="c-team ${where}">${inner}</div>`;
  const open = () => ctx.ctl.openTeamByCode(code, name, logo);
  return html`<div
    class="c-team ${where} tappable"
    role="button"
    tabindex="0"
    title=${`Visa ${name ?? code}`}
    @click=${open}
    @keydown=${onActivate(open)}
  >
    ${inner}
  </div>`;
}

function liveLine(stateObj: HassEntity) {
  const a = stateObj.attributes ?? {};
  const period = a.period ? String(a.period).replace(/^P/i, "") : null;
  const label = a.intermission
    ? "Paus"
    : [period && (/^\d+$/.test(period) ? `P${period}` : period), a.clock].filter(Boolean).join(" · ");
  return html`<span class="c-live"><span class="dot"></span>${label || "LIVE"}</span>`;
}

function resultLine(result: Row) {
  const extra = result.decided_in ? DECIDED_IN[result.decided_in] : null;
  const cls = result.won === true ? "won" : result.won === false ? "lost" : "";
  return html`<span class=${cls}>${extra ?? "Slut"}</span>`;
}

function nextLine(ctx: Ctx, start: Date) {
  const { locale } = ctx;
  const day = relativeDay(start, locale);
  return day ?? `${start.toLocaleDateString(locale, WEEKDAY)} ${start.toLocaleDateString(locale, DATE)}`;
}

/** The compact face. `kind` says which of the three it is showing. */
export function compactFace(
  ctx: Ctx,
  a: Row,
  kind: "live" | "result" | "next",
  live: HassEntity | undefined,
  next: HassEntity | undefined,
  result: Row | null,
  preview: Row | null,
) {
  let big: unknown = "-";
  let small: unknown = nothing;
  if (kind === "live" && live) {
    big = live.state;
    small = liveLine(live);
  } else if (kind === "result" && result) {
    big = result.score;
    small = resultLine(result);
  } else {
    const start = new Date(next?.state ?? "");
    if (!Number.isNaN(start.getTime())) {
      big = start.toLocaleTimeString(ctx.locale, timeFormat(ctx.hass));
      small = nextLine(ctx, start);
    }
  }
  const middle = html`<div class="c-big ${kind}">${big}</div><div class="c-small">${small}</div>`;
  const open = preview ? () => ctx.ctl.openPreview(preview) : null;
  return html`
    <div class="compact">
      ${badge(a.home_logo, "c-bg home")} ${badge(a.away_logo, "c-bg away")}
      ${side(ctx, "home", a.home_code, a.home_team, a.home_logo)}
      ${open
        ? html`<div
            class="c-middle tappable"
            role="button"
            tabindex="0"
            title="Inför matchen"
            @click=${open}
            @keydown=${onActivate(open)}
          >
            ${middle}
          </div>`
        : html`<div class="c-middle">${middle}</div>`}
      ${side(ctx, "away", a.away_code, a.away_team, a.away_logo)}
    </div>
  `;
}

export const compactStyles = css`
  .compact {
    position: relative;
    overflow: hidden;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    padding: 12px 14px;
    border-radius: var(--ha-card-border-radius, 12px);
  }
  .compact .c-bg {
    position: absolute;
    top: 50%;
    height: 170%;
    width: auto;
    opacity: 0.1;
    transform: translateY(-50%);
    pointer-events: none;
    z-index: 0;
  }
  .compact .c-bg.placeholder { display: none; }
  .compact .c-bg.home { left: -24px; }
  .compact .c-bg.away { right: -24px; }
  .c-team, .c-middle { position: relative; z-index: 1; }
  .c-team {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    border-radius: 10px;
  }
  .c-team.away { flex-direction: row-reverse; text-align: right; }
  .c-crest { width: 36px; height: 36px; object-fit: contain; flex: none; }
  .c-crest.placeholder { width: 36px; height: 36px; }
  .c-name {
    font-weight: 600;
    font-size: 1.05em;
    color: var(--primary-text-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .c-middle { text-align: center; min-width: 64px; border-radius: 10px; padding: 0 4px; }
  .c-big {
    font-size: 1.45em;
    font-weight: 600;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
    color: var(--primary-text-color);
  }
  .c-small {
    font-size: 0.85em;
    color: var(--secondary-text-color);
    white-space: nowrap;
  }
  .c-small .won { color: var(--success-color, #43a047); }
  .c-small .lost { color: var(--error-color, #e53935); }
  .c-live { display: inline-flex; align-items: center; gap: 5px; color: var(--error-color, #e53935); }
  .c-live .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
    animation: c-pulse 1.6s ease-in-out infinite;
  }
  @keyframes c-pulse { 50% { opacity: 0.35; } }
  .c-team.tappable, .c-middle.tappable { cursor: pointer; }
  .c-team.tappable:hover, .c-middle.tappable:hover { background: rgba(127, 127, 127, 0.1); }
  .c-team.tappable:focus-visible, .c-middle.tappable:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }
  @media (max-width: 420px) {
    .c-crest, .c-crest.placeholder { width: 30px; height: 30px; }
    .c-name { font-size: 0.95em; }
  }
`;
