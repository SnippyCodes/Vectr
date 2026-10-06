import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { motionTokens } from "@/lib/motion-tokens";
import styles from "./action-button.module.css";

const pressVariants = {
  pressed: (button) => ({
    scale: (button.current?.offsetWidth ?? 0) > 220 ? 0.985 : 0.97,
    transition: {
      duration: motionTokens.duration.instant,
      ease: [...motionTokens.ease.standard],
    },
  }),
};

// Crisp, flat resting and animation states - zero blur per DESIGN.md
const rest = { opacity: 1, y: 0, scale: 1 };
const glyphIn = { opacity: 0, y: 4 };
const glyphOut = {
  opacity: 0,
  y: -4,
  transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] },
};
const iconIn = { opacity: 0, scale: 0.6 };
const iconOut = {
  ...iconIn,
  transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] },
};
const arrowIn = { opacity: 0, x: -6 };
const arrowOut = {
  opacity: 0,
  x: 8,
  transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] },
};
const iconRest = { ...rest, x: 0 };
const fadeIn = { ...rest, opacity: 0 };
const fadeOut = { opacity: 0, transition: { duration: motionTokens.duration.instant } };

const iconEnter = {
  ...motionTokens.spring.snappy,
  opacity: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.enter] },
};

/**
 * Springs the wrapper to the natural width of its content when the text changes,
 * so new text never snaps the layout.
 */
function useMorphWidth(content, key, reduced) {
  const width = useMotionValue("auto");
  const lastKey = useRef(key);
  const armedUntil = useRef(0);

  useLayoutEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    armedUntil.current = performance.now() + 700;
  }, [key]);

  useEffect(() => {
    const node = content.current;
    const slot = node?.parentElement;
    if (!node || !slot || typeof ResizeObserver === "undefined") return;

    let measured = false;
    const observer = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.width;
      if (!next || !measured || reduced || performance.now() > armedUntil.current) {
        measured = next > 0;
        width.jump(next || "auto");
        delete slot.dataset.morphing;
        return;
      }
      slot.dataset.morphing = "";
      animate(width, next, {
        ...motionTokens.spring.morph,
        onComplete: () => {
          delete slot.dataset.morphing;
        },
      });
    });

    observer.observe(node);
    return () => observer.disconnect();
  }, [content, reduced, width]);

  return width;
}

/** The success tick draws itself from its short stroke, the way a hand would write it. */
function DrawnCheck({ reduced }) {
  return (
    <svg
      className={styles.statusIcon}
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <motion.path
        d="M4 12l5 5L20 6"
        initial={reduced ? false : { pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{
          pathLength: {
            duration: motionTokens.duration.standard,
            ease: [...motionTokens.ease.enter],
            delay: 0.05,
          },
          opacity: { duration: 0.05, delay: 0.05 },
        }}
      />
    </svg>
  );
}

const toGlyphs = (chars, seq) =>
  chars.map((char, order) => ({ id: `${seq}:${order}`, char, order }));

/** Shared leading and trailing characters keep their identity, so only the changed run of text is replaced. */
function useGlyphs(text) {
  const [state, setState] = useState(() => ({ text, seq: 0, glyphs: toGlyphs([...text], 0) }));

  if (state.text === text) return state.glyphs;

  const prev = [...state.text];
  const next = [...text];
  let start = 0;
  let end = 0;

  while (start < prev.length && start < next.length && prev[start] === next[start]) start++;
  while (
    end < prev.length - start &&
    end < next.length - start &&
    prev[prev.length - 1 - end] === next[next.length - 1 - end]
  )
    end++;

  if (start < 2) start = 0;
  if (end < 2) end = 0;

  const seq = state.seq + 1;
  const glyphs = [
    ...state.glyphs.slice(0, start),
    ...toGlyphs(next.slice(start, next.length - end), seq),
    ...state.glyphs.slice(state.glyphs.length - end),
  ];

  setState({ text, seq, glyphs });
  return glyphs;
}

/** Morphs one label into the next with per-character transitions */
function MorphText({ text, reduced }) {
  const glyphs = useGlyphs(text);
  const rowRef = useRef(null);
  const width = useMorphWidth(rowRef, text, reduced);

  return (
    <motion.span className={styles.morph} style={{ width }} aria-hidden="true">
      <span ref={rowRef} className={styles.glyphs}>
        <AnimatePresence mode="popLayout" initial={false}>
          {glyphs.map((glyph) => (
            <motion.span
              key={glyph.id}
              className={styles.glyph}
              layout={reduced ? false : "position"}
              layoutDependency={text}
              initial={reduced ? fadeIn : glyphIn}
              animate={rest}
              exit={reduced ? fadeOut : glyphOut}
              transition={
                reduced
                  ? { duration: motionTokens.duration.instant }
                  : {
                      duration: motionTokens.duration.standard,
                      ease: [...motionTokens.ease.enter],
                      delay: Math.min(glyph.order * motionTokens.stagger.char, 0.1),
                      layout: motionTokens.spring.morph,
                    }
              }
            >
              {glyph.char}
            </motion.span>
          ))}
        </AnimatePresence>
      </span>
    </motion.span>
  );
}

/** Default trailing arrow */
function DefaultArrow() {
  return (
    <svg
      className={styles.arrow}
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  );
}

/**
 * ActionButton - High-precision async commit button.
 * Ideal for Sync, Refresh, Save, and Submit actions.
 * Morphs through Idle -> Pending -> Success states with spring physics and auto-reset.
 */
export function ActionButton({
  label,
  successLabel = "Saved",
  pendingLabel = "Saving",
  onAction,
  resetAfterMs = 2400,
  onActionError,
  variant = "secondary", // "primary" | "secondary" | "ghost"
  size = "md",          // "sm" | "md" | "lg"
  icon = null,
  className = "",
  disabled = false,
  ...props
}) {
  const [state, setState] = useState("idle"); // "idle" | "pending" | "success"
  const resetTimer = useRef(null);
  const buttonRef = useRef(null);
  const reduceMotion = useReducedMotion() ?? false;
  const text = state === "pending" ? pendingLabel : state === "success" ? successLabel : label;

  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  async function run(e) {
    e?.preventDefault?.();
    if (state === "pending" || disabled) return;
    if (resetTimer.current) clearTimeout(resetTimer.current);

    setState("pending");
    try {
      const result = onAction?.();
      if (result instanceof Promise) {
        await result;
      }
      setState("success");
      if (resetAfterMs > 0) {
        resetTimer.current = setTimeout(() => setState("idle"), resetAfterMs);
      }
    } catch (error) {
      setState("idle");
      onActionError?.(error);
    }
  }

  const pending = state === "pending";
  const isIdle = state === "idle";
  const idleIcon = icon || <DefaultArrow />;

  const classes = [
    styles.button,
    styles[variant],
    styles[size],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <motion.button
      {...props}
      ref={buttonRef}
      tabIndex={props.tabIndex ?? 0}
      type={props.type ?? "button"}
      className={classes}
      disabled={disabled}
      aria-disabled={pending ? true : props["aria-disabled"]}
      aria-busy={pending}
      data-state={state}
      onClick={run}
      custom={buttonRef}
      variants={pressVariants}
      whileTap={reduceMotion || disabled || pending ? undefined : "pressed"}
      transition={motionTokens.spring.snappy}
    >
      <span className={styles.content} aria-hidden="true">
        <MorphText text={text} reduced={reduceMotion} />
        <span className={styles.iconSlot}>
          <AnimatePresence initial={false}>
            <motion.span
              key={state}
              className={styles.phase}
              initial={reduceMotion ? fadeIn : isIdle ? arrowIn : iconIn}
              animate={iconRest}
              exit={reduceMotion ? fadeOut : isIdle ? arrowOut : iconOut}
              transition={reduceMotion ? { duration: motionTokens.duration.instant } : iconEnter}
            >
              {pending ? (
                <span className={styles.spinner} />
              ) : state === "success" ? (
                <DrawnCheck reduced={reduceMotion} />
              ) : (
                idleIcon
              )}
            </motion.span>
          </AnimatePresence>
        </span>
      </span>
      <span className={styles.visuallyHidden}>{label}</span>
      <span className={styles.visuallyHidden} role="status">
        {state === "pending" ? pendingLabel : state === "success" ? successLabel : ""}
      </span>
    </motion.button>
  );
}

export default ActionButton;
