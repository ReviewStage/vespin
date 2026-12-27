import {
  type ComponentPropsWithRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { joinRefs } from "../../join-refs.js";

export type PaginationProps = Omit<ComponentPropsWithRef<"nav">, "children" | "onChange"> & {
  page: number;
  onPageChange?: ((page: number) => void) | undefined;
  pageHref?: ((page: number) => string) | undefined;
  total?: number;
  pageSize?: number;
  pageCount?: number;
  pageSizes?: number[];
  onPageSizeChange?: (pageSize: number) => void;
  siblings?: number;
  compact?: boolean;
  disabled?: boolean;
};

const fmt = new Intl.NumberFormat("en-US");

export function Pagination({
  page: pageProp,
  onPageChange,
  pageHref,
  total,
  pageSize = 20,
  pageCount,
  pageSizes,
  onPageSizeChange,
  siblings = 1,
  compact = false,
  disabled = false,
  className,
  "aria-label": ariaLabel = "Pagination",
  ref,
  ...rest
}: PaginationProps) {
  const uid = useId();
  const size = Math.max(1, Math.floor(pageSize) || 1);
  const rows = total != null && Number.isFinite(total) ? Math.max(0, Math.floor(total)) : null;

  const count = Math.max(
    1,
    rows != null ? Math.ceil(rows / size) : Math.floor(pageCount ?? 1) || 1,
  );

  const page = Math.min(count, Math.max(1, Math.floor(pageProp) || 1));
  const sib = Math.max(0, Math.floor(siblings) || 0);
  const nav = useRef<HTMLElement | null>(null);
  const [tight, setTight] = useState(false);
  const tightAt = useRef(0);
  const sig = `${count}|${sib}|${compact}`;
  const [seen, setSeen] = useState(sig);

  if (seen !== sig) {
    setSeen(sig);
    setTight(false);
  }

  useLayoutEffect(() => {
    const el = nav.current;

    if (!el || tight || compact) return;

    if (el.scrollWidth > el.clientWidth + 1) {
      tightAt.current = el.clientWidth;
      setTight(true);
    }
  }, [tight, compact, sig, page]);
  useEffect(() => {
    const el = nav.current;

    if (!el || typeof ResizeObserver === "undefined") return;

    const ro = new ResizeObserver(() => {
      if (el.scrollWidth > el.clientWidth + 1) {
        tightAt.current = el.clientWidth;
        setTight(true);
      } else if (el.clientWidth > tightAt.current + 1) setTight(false);
    });

    ro.observe(el);

    return () => ro.disconnect();
  }, []);
  const follow = useRef(false);
  useLayoutEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    nav.current
      ?.querySelector<HTMLElement>(`[data-page="${page}"]`)
      ?.focus({ preventScroll: true });
  }, [page]);

  const go = (to: number, fromNumber = false) => {
    if (disabled) return;
    const next = Math.min(count, Math.max(1, to));

    if (next === page) return;
    follow.current = fromNumber && !!nav.current?.contains(document.activeElement);
    onPageChange?.(next);
  };

  const first = rows === 0 ? 0 : (page - 1) * size + 1;
  const last = rows == null ? 0 : Math.min(page * size, rows);
  const numbers = !compact && !tight;

  const sizes = pageSizes?.length
    ? [...new Set([...pageSizes, size])].filter((s) => s > 0).sort((a, b) => a - b)
    : null;

  return (
    <nav
      {...rest}
      ref={joinRefs(nav, ref)}
      aria-label={ariaLabel}
      className={["ui-pgn", className].filter(Boolean).join(" ")}
      data-disabled={disabled || undefined}
      data-numbers={numbers || undefined}
      data-digits={fmt.format(count).length}
    >
      <div className="ui-pgn__info">
        {sizes && (
          <label className="ui-pgn__size">
            <span className="ui-pgn__size-label">Rows per page</span>
            <span className="ui-pgn__select">
              <select
                id={`${uid}-size`}
                value={size}
                disabled={disabled}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  onPageSizeChange?.(next);
                  const keep = Math.floor(((page - 1) * size) / next) + 1;

                  if (keep !== page) onPageChange?.(keep);
                }}
              >
                {sizes.map((s) => (
                  <option key={s} value={s}>
                    {fmt.format(s)}
                  </option>
                ))}
              </select>
              <ChevronDownIcon />
            </span>
          </label>
        )}
        <span className="ui-pgn__range" aria-live="polite" aria-atomic="true">
          {rows != null ? (
            rows === 0 ? (
              "0 of 0"
            ) : (
              <>
                {fmt.format(first)}–{fmt.format(last)} <span className="ui-pgn__of">of</span>{" "}
                {fmt.format(rows)}
              </>
            )
          ) : (
            <>
              Page {fmt.format(page)} <span className="ui-pgn__of">of</span> {fmt.format(count)}
            </>
          )}
        </span>
      </div>

      <ul className="ui-pgn__pages">
        <li>
          <PageControl
            className="ui-pgn__step"
            href={pageHref?.(page - 1)}
            rel="prev"
            aria-label="Previous page"
            aria-disabled={disabled || page <= 1 || undefined}
            onClick={() => go(page - 1)}
          >
            <ChevronIcon dir="left" />
          </PageControl>
        </li>
        {numbers &&
          slots(page, count, sib).map((p, i) =>
            p === 0 ? (
              <li key={i} className="ui-pgn__gap" aria-hidden="true">
                …
              </li>
            ) : (
              <li key={i}>
                <PageControl
                  className="ui-pgn__num"
                  href={pageHref?.(p)}
                  data-page={p}
                  aria-label={`Page ${fmt.format(p)}`}
                  aria-current={p === page ? "page" : undefined}
                  aria-disabled={disabled || undefined}
                  onClick={() => go(p, true)}
                >
                  {fmt.format(p)}
                </PageControl>
              </li>
            ),
          )}
        <li>
          <PageControl
            className="ui-pgn__step"
            href={pageHref?.(page + 1)}
            rel="next"
            aria-label="Next page"
            aria-disabled={disabled || page >= count || undefined}
            onClick={() => go(page + 1)}
          >
            <ChevronIcon dir="right" />
          </PageControl>
        </li>
      </ul>
    </nav>
  );
}

function slots(page: number, count: number, sib: number): number[] {
  const n = 2 * sib + 5;

  const run = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);

  if (count <= n) return run(1, count);

  if (page - sib <= 3) return [...run(1, n - 2), 0, count];

  if (page + sib >= count - 2) return [1, 0, ...run(count - (n - 3), count)];

  return [1, 0, ...run(page - sib, page + sib), 0, count];
}

function ChevronIcon({ dir }: { dir: "left" | "right" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
    >
      <path d={dir === "left" ? "M15 6s-6 4.42-6 6 6 6 6 6" : "M9 6s6 4.42 6 6-6 6-6 6"} />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
    >
      <path d="M18 9s-4.42 6-6 6-6-6-6-6" />
    </svg>
  );
}

function PageControl({
  href,
  rel,
  ...props
}: Pick<ComponentPropsWithRef<"a">, "href" | "rel"> &
  Pick<
    ComponentPropsWithRef<"button">,
    "className" | "aria-label" | "aria-current" | "aria-disabled" | "children"
  > & { "data-page"?: number; onClick: () => void }) {
  if (href === undefined) return <button type="button" {...props} />;

  if (props["aria-disabled"]) return <a role="link" {...props} />;

  return <a href={href} rel={rel} {...props} />;
}

export interface PaginationStep {
  readonly href: string;
  readonly label: string;
  readonly text: string;
}

export function PaginationSteps({
  label,
  previous,
  next,
}: {
  label: string;
  previous: PaginationStep | undefined;
  next: PaginationStep | undefined;
}) {
  return (
    <nav className="ui-pgn" aria-label={label}>
      {previous && (
        <a className="ui-pgn__step" href={previous.href} rel="prev" aria-label={previous.label}>
          <ChevronIcon dir="left" />
          {previous.text}
        </a>
      )}
      {next && (
        <a
          className="ui-pgn__step ui-pgn__step--next"
          href={next.href}
          rel="next"
          aria-label={next.label}
        >
          {next.text}
          <ChevronIcon dir="right" />
        </a>
      )}
    </nav>
  );
}
