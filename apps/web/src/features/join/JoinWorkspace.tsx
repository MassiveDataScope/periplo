import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQuerySession } from "@massivedatascope/loom-front/react";
import type { ResultBuffer } from "@massivedatascope/loom-front/arrow";
import { Button, ButtonLink, ColumnType, ErrorNotice, Progress } from "@massivedatascope/loom-front/ui";
import type { Dependencies } from "../../app/dependencies";
import type { PreferencesStore } from "../../app/preferences";
import { leaveOnClick } from "../../app/leave";
import { placeName } from "../../app/place-name";
import { href, type Route } from "../../app/routes";
import type { Catalog } from "../catalog-tree/catalog-model";
import { ResultPane } from "../table/data/ResultPane";
import { TableHeader } from "../table/TableHeader";
import { crumbsFor } from "../lake/crumbs";
import { useTableFacts } from "../lake/useTableFacts";
import { CheckJoinCard, type CheckJoinState } from "./CheckJoinCard";
import { Connectors, type ConnectorLink } from "./Connectors";
import {
  addTable,
  baseAlias,
  buildCheckJoinSql,
  buildJoinSql,
  canPair,
  joinedTables,
  keysOf,
  orderedAliases,
  pairColumns,
  readCheckJoin,
  removePair,
  removeTable,
  setKind,
  setOutput,
  type CheckJoinResult,
  type JoinDefinition,
  type JoinKind,
  type JoinPairSide,
  type JoinTable,
} from "./join-model";
import { SqlReceipt } from "./SqlReceipt";
import { TableCard, type Armed, type BandRow } from "./TableCard";
import { TablePicker } from "./TablePicker";
import { readJoinTable } from "./join-tables";
import { RestoreNotice } from "./RestoreNotice";
import { useJoinFromUrl } from "./useJoinFromUrl";
import styles from "./JoinWorkspace.module.css";

export interface JoinWorkspaceProps {
  readonly dependencies: Dependencies;
  readonly preferences: PreferencesStore;
  readonly catalog: Catalog | null;
  readonly database: string;
  readonly table: string;
  /** A column of the base table to arm on arrival ("Join on this column…"), claimed once. */
  readonly arm?: string;
  /** The whole join from the URL (`encodeJoinSpec`): restored on arrival, then kept up to date in place. */
  readonly spec?: string;
  /** Where the workspace was opened from, read once on arrival: each edit replaces the URL, and must not move it. */
  readonly back: Route | null;
  /** Hands the join's SQL to the free SQL workspace, the same way Home and the database page do. */
  onOpenInEditor(sql: string): void;
  /** Replaces the join's spec in the URL in place (none for the base table alone), without a new history entry. */
  onSpecChange(spec: string | undefined): void;
}

/** Below this, a pointer release is a click that missed, not a drag: click keeps handling it. */
const DRAG_THRESHOLD_PX = 4;

interface DragState {
  readonly from: Armed;
  readonly originX: number;
  readonly originY: number;
  readonly x: number;
  readonly y: number;
  readonly moved: boolean;
}

function rowsOf(buffer: ResultBuffer, count: number): Record<string, unknown>[] {
  const fields = buffer.schema?.fields ?? [];
  return Array.from({ length: count }, (_, row) => {
    const record: Record<string, unknown> = {};
    fields.forEach((field, column) => {
      const cell = buffer.cell(row, column);
      record[field.name] = cell.kind === "null" ? null : cell.fullText();
    });
    return record;
  });
}

function bandRowsFor(
  def: JoinDefinition,
  alias: string,
  suggestedKeys: ReadonlySet<string>,
  onRemove: (owner: string, rightColumn: string) => void,
): BandRow[] {
  const own = def.joins.find((step) => step.alias === alias);
  const ownRows: BandRow[] = (own?.pairs ?? []).map((pair) => ({
    column: pair.right,
    otherAlias: pair.left.alias,
    otherColumn: pair.left.column,
    suggested: suggestedKeys.has(`${alias}:${pair.right}`),
    remove: () => onRemove(alias, pair.right),
  }));
  const referencedRows: BandRow[] = def.joins.flatMap((step) =>
    step.pairs
      .filter((pair) => pair.left.alias === alias)
      .map((pair) => ({
        column: pair.left.column,
        otherAlias: step.alias,
        otherColumn: pair.right,
        suggested: suggestedKeys.has(`${step.alias}:${pair.right}`),
        remove: () => onRemove(step.alias, pair.right),
      })),
  );
  return [...ownRows, ...referencedRows];
}

/** Which of two tables a pair belongs to: always the one added later. */
function ownerOf(def: JoinDefinition, a: JoinPairSide, b: JoinPairSide): JoinPairSide {
  const order = orderedAliases(def);
  return order.indexOf(a.alias) < order.indexOf(b.alias) ? b : a;
}

/**
 * Tables face to face: a card per table, pairs made by click or by dragging a wire, a check before Run
 * and a live SQL receipt. Owns its own query sessions (Run and Check are independent), so it survives
 * leaving the table's Data tab.
 */
export function JoinWorkspace({ dependencies, preferences, catalog, database, table, arm, spec, back, onOpenInEditor, onSpecChange }: JoinWorkspaceProps) {
  const { t, i18n } = useTranslation();
  const facts = useTableFacts(dependencies, database, table, ["detail", "stats", "history"]);
  const detail = useMemo(() => facts.detail ?? { kind: "loading" as const }, [facts.detail]);

  const base = useMemo<JoinTable | null>(() => (detail.kind === "ready" ? { database, table, columns: detail.value.fields } : null), [detail, database, table]);
  const { def, setDef, notice: restoreNotice } = useJoinFromUrl(dependencies.tableFacts, base, spec, onSpecChange);
  const [armed, setArmed] = useState<Armed | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  /** Pair keys (`alias:column`) that `addTable` proposed, untouched since: dashed in the band and the wires. */
  const [suggestedKeys, setSuggestedKeys] = useState<ReadonlySet<string>>(new Set());
  const [status, announce] = useState("");
  /** Open or closed by hand; until then, open while the join has no other table to show. */
  const [pickerChoice, setPickerOpen] = useState<boolean | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [checkPhase, setCheckPhase] = useState<Exclude<CheckJoinState, "done" | "unavailable">>("idle");
  const [checkGeneration, setCheckGeneration] = useState<number | null>(null);
  const claimedArm = useRef(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const bandNodes = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    if (claimedArm.current || def === null || detail.kind !== "ready") return;
    claimedArm.current = true;
    if (!arm) return;
    const field = detail.value.fields.find((candidate) => candidate.name === arm);
    if (!field) return;
    // The arm in the URL is claimed once, when the base table's columns have arrived from the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setArmed({ alias: baseAlias({ base: def.base }), column: field.name, type: field.type });
    setPickerOpen(false);
  }, [def, detail, arm]);

  const session = useQuerySession(dependencies.createQuerySession);
  const checkSession = useQuerySession(dependencies.createQuerySession);
  const busy = session.state.kind === "starting" || session.state.kind === "streaming";

  const built = def ? buildJoinSql(def) : { ok: false as const, reasons: [] };
  const builtCheck = def ? buildCheckJoinSql(def) : { ok: false as const };

  const checkSettled = checkSession.isCompletedFor(checkGeneration);
  const checkResults: readonly CheckJoinResult[] | null = useMemo(() => {
    if (!checkSettled || checkSession.state.kind !== "completed" || !checkSession.resource) return null;
    return readCheckJoin(rowsOf(checkSession.resource, checkSession.state.status.rows), def?.joins.map((step) => step.alias) ?? []);
  }, [checkSettled, checkSession.state, checkSession.resource, def]);

  const checkState: CheckJoinState = checkPhase === "running" && checkSettled && checkSession.state.kind === "completed" ? "done" : checkPhase;

  /** Any change after Check was pressed outdates its figures, finished or still running; reads the phase at update time, not this render's. */
  const markStale = () => {
    setCheckPhase((phase) => (phase === "idle" ? phase : "stale"));
  };

  const mutate = (change: (current: JoinDefinition) => JoinDefinition) => {
    setDef((current) => (current ? change(current) : current));
    markStale();
  };

  /** A pair key (`alias:column`) that is no longer a suggestion: made by hand it draws solid, removed it goes. */
  const forgetSuggestion = (key: string) => setSuggestedKeys((current) => new Set([...current].filter((entry) => entry !== key)));

  const markManual = (a: JoinPairSide, b: JoinPairSide) => {
    if (!def) return;
    const owner = ownerOf(def, a, b);
    forgetSuggestion(`${owner.alias}:${owner.column}`);
  };

  const pairFromCard = (a: JoinPairSide, b: JoinPairSide) => {
    markManual(a, b);
    mutate((current) => pairColumns(current, a, b));
  };

  const removeOnePair = (owner: string, rightColumn: string) => {
    mutate((current) => removePair(current, owner, rightColumn));
    forgetSuggestion(`${owner}:${rightColumn}`);
  };

  /** Adds a table the picker chose to `current`; false when it could not be read. */
  const pick = async (current: JoinDefinition, otherDatabase: string, otherTable: string): Promise<boolean> => {
    const picked = await readJoinTable(dependencies.tableFacts, otherDatabase, otherTable);
    if (picked.kind !== "ready") return false;
    const next = addTable(current, picked.table);
    const step = next.joins.at(-1);
    setDef(next);
    markStale();
    if (step) setSuggestedKeys((keys) => new Set([...keys, ...step.pairs.map((pair) => `${step.alias}:${pair.right}`)]));
    setPickerOpen(false);
    return true;
  };

  const runJoin = () => {
    if (!built.ok) return;
    session.run(built.sql);
    setCollapsed(true);
  };

  const checkJoin = () => {
    if (!builtCheck.ok) return;
    const generation = checkSession.run(builtCheck.sql);
    setCheckGeneration(generation);
    setCheckPhase("running");
  };

  const onDragStart = (ref: Armed, point: { readonly x: number; readonly y: number }) => {
    setDrag({ from: ref, originX: point.x, originY: point.y, x: point.x, y: point.y, moved: false });
  };

  const onBoardPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const dx = event.clientX - drag.originX;
    const dy = event.clientY - drag.originY;
    const moved = drag.moved || Math.hypot(dx, dy) > DRAG_THRESHOLD_PX;
    setDrag({ ...drag, x: event.clientX, y: event.clientY, moved });
  };

  const onDragEnd = (ref: Armed) => {
    const active = drag;
    setDrag(null);
    // Released with no real movement: a plain click released over its own button, already handled by onClick.
    if (!active || !active.moved || !def) return;
    if (active.from.alias === ref.alias) return;
    if (!canPair(active.from.type, ref.type)) return;
    pairFromCard(active.from, ref);
    announce(t("join.paired", { a: `${active.from.alias}.${active.from.column}`, b: `${ref.alias}.${ref.column}` }));
  };

  const registerBandNode = (key: string, node: HTMLElement | null) => {
    if (node) bandNodes.current.set(key, node);
    else bandNodes.current.delete(key);
  };

  // Ctrl/Cmd+Enter runs, Ctrl/Cmd+Shift+Enter checks, Esc cancels a drag or disarms.
  useEffect(() => {
    if (collapsed) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        if (event.shiftKey) checkJoin();
        else runJoin();
      } else if (event.key === "Escape") {
        if (drag) setDrag(null);
        else if (armed) setArmed(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsed, armed, drag, built, builtCheck]);

  const crumbs = crumbsFor(catalog, database, table, { database: true });
  // Closing the join returns to its base table: one step back when the join was opened from there.
  const tableRoute: Route = { kind: "table", database, table, tab: "data" };
  const stats = facts.stats?.kind === "ready" ? facts.stats.value : null;

  const chainLabel = def ? [def.base.table, ...def.joins.map((step) => step.table.table)].join(" ⟕ ") : table;
  const effectiveArmed = drag ? drag.from : armed;

  const links: readonly ConnectorLink[] = def
    ? def.joins.flatMap((step) =>
        step.pairs.map((pair) => {
          const type = step.table.columns.find((column) => column.name === pair.right)?.type ?? "";
          return {
            id: `${step.alias}:${pair.right}`,
            fromKey: `${pair.left.alias}:${pair.left.column}`,
            toKey: `${step.alias}:${pair.right}`,
            family: ColumnType.parse(type).family,
            suggested: suggestedKeys.has(`${step.alias}:${pair.right}`),
          };
        }),
      )
    : [];
  const liveWire = drag && drag.moved ? { x1: drag.originX, y1: drag.originY, x2: drag.x, y2: drag.y, family: ColumnType.parse(drag.from.type).family } : null;

  return (
    <div className={styles.page}>
      <TableHeader
        crumbs={crumbs}
        back={back ? { route: back, label: placeName(back, t) } : null}
        title={t("join.workspaceTitle", { table })}
        freshness={facts.freshness}
        stats={stats}
        columns={detail.kind === "ready" ? detail.value.fields.length : null}
        version={detail.kind === "ready" ? detail.value.delta_version : null}
      >
        <ButtonLink href={href(tableRoute)} onClick={leaveOnClick(tableRoute)}>
          {t("join.close")}
        </ButtonLink>
      </TableHeader>

      <p aria-live="polite" className={styles.srOnly}>
        {status}
      </p>

      {detail.kind === "failed" ? <ErrorNotice title={t("table.unreadable")} error={detail.error} /> : null}
      {restoreNotice ? <RestoreNotice notice={restoreNotice} /> : null}
      {detail.kind === "loading" ? <Progress label={t("table.loading", { table })} /> : null}

      {def && collapsed ? (
        <div className={styles.strip}>
          <span className={styles.mono}>{t("join.stripLabel", { chain: chainLabel })}</span>
          <Button onClick={() => setCollapsed(false)}>{t("join.editJoin")}</Button>
          <ButtonLink aria-label={t("join.close")} href={href(tableRoute)} onClick={leaveOnClick(tableRoute)}>
            ×
          </ButtonLink>
        </div>
      ) : null}

      {def && !collapsed ? (
        <div className={styles.workspace}>
          <TablePicker
            catalog={catalog}
            joined={joinedTables(def)}
            open={pickerChoice ?? def.joins.length === 0}
            onOpenChange={setPickerOpen}
            onPick={(otherDatabase, otherTable) => pick(def, otherDatabase, otherTable)}
          />

          <div className={styles.board} ref={boardRef} onPointerMove={onBoardPointerMove} onPointerUp={() => setDrag(null)}>
            <Connectors board={boardRef} nodes={bandNodes} links={links} live={liveWire} />
            {joinedTables(def).map((entry2) => {
              const step = def.joins.find((candidate) => candidate.alias === entry2.alias);
              const output = new Set(def.output[entry2.alias] ?? []);
              const keys = keysOf(def, entry2.alias);
              const band = bandRowsFor(def, entry2.alias, suggestedKeys, removeOnePair);
              return (
                <TableCard
                  key={entry2.alias}
                  alias={entry2.alias}
                  table={entry2.table}
                  kind={step?.kind}
                  keys={keys}
                  output={output}
                  band={band}
                  armed={effectiveArmed}
                  announce={announce}
                  onArm={setArmed}
                  onPairWith={(ref) => {
                    if (!armed) return;
                    pairFromCard(armed, ref);
                    setArmed(null);
                  }}
                  onToggleOutput={(column) =>
                    mutate((current) => {
                      const next = new Set(current.output[entry2.alias] ?? []);
                      if (next.has(column)) next.delete(column);
                      else next.add(column);
                      return setOutput(
                        current,
                        entry2.alias,
                        entry2.table.columns.map((c) => c.name).filter((name) => next.has(name)),
                      );
                    })
                  }
                  onSetOutput={(columns) => mutate((current) => setOutput(current, entry2.alias, columns))}
                  onSetKind={step ? (kind: JoinKind) => mutate((current) => setKind(current, entry2.alias, kind)) : undefined}
                  onRemoveTable={step ? () => mutate((current) => removeTable(current, entry2.alias)) : undefined}
                  onDragStart={onDragStart}
                  onDragEnd={onDragEnd}
                  registerBandNode={registerBandNode}
                />
              );
            })}
          </div>

          <div className={styles.instrument}>
            <CheckJoinCard state={def.joins.length === 0 ? "unavailable" : checkState} results={checkResults} language={i18n.language} onCheck={checkJoin} />
            <SqlReceipt built={built} busy={busy} onRun={runJoin} onOpenInEditor={() => (built.ok ? onOpenInEditor(built.sql) : undefined)} />
          </div>
        </div>
      ) : null}

      {collapsed ? (
        <div className={styles.resultArea}>
          <ResultPane state={session.state} buffer={session.resource} fields={null} stats={null} shown="join" preferences={preferences} />
        </div>
      ) : null}
    </div>
  );
}
