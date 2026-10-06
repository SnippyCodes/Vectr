import React, { forwardRef, isValidElement, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { AnimatePresence, animate, motion, useIsPresent, useMotionValue, useReducedMotion } from "motion/react";
import { motionTokens } from "@/lib/motion-tokens";
import styles from "./button.module.css";

/**
 * Icon buttons press a little deeper, wide buttons a little less,
 * so every size reads as the same physical push.
 */
const pressVariants = {
  pressed: (button) => {
    const width = button.current?.offsetWidth ?? 0;
    return {
      scale: width > 220 ? 0.985 : width && width <= 48 ? 0.96 : 0.97,
      transition: {
        duration: motionTokens.duration.instant,
        ease: [...motionTokens.ease.standard],
      },
    };
  },
};

// Flat, crisp resting state - zero blur per DESIGN.md
const rest = { opacity: 1, y: 0, scale: 1 };
const textIn = { opacity: 0, y: 3 };
const textOut = {
  opacity: 0,
  y: -3,
  transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] },
};
const iconIn = { opacity: 0, scale: 0.7 };
const iconOut = {
  opacity: 0,
  scale: 0.7,
  transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] },
};
const fadeIn = { ...rest, opacity: 0 };
const fadeOut = { opacity: 0, transition: { duration: motionTokens.duration.instant } };

const iconEnter = {
  ...motionTokens.spring.snappy,
  opacity: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.enter] },
};

/**
 * Generate a deterministic key for label content:
 * Text plus element names, so changed text/icons crossfade while prop updates stay in place.
 */
function labelKey(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number" || typeof node === "bigint") return String(node);
  if (Array.isArray(node)) return node.map(labelKey).join("");
  if (!isValidElement(node)) return "";
  const type = node.type;
  const typeName = typeof type === "string" ? type : type?.displayName ?? type?.name ?? "";
  return `<${typeName}>${labelKey(node.props?.children)}`;
}

/**
 * Springs the slot to the natural width of the incoming label when it changes,
 * preventing sudden layout snaps.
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

function LabelPhase({ children, icon, reduced, ref }) {
  const present = useIsPresent();
  return (
    <motion.span
      ref={ref}
      className={styles.labelPhase}
      aria-hidden={present ? undefined : true}
      initial={reduced ? fadeIn : icon ? iconIn : textIn}
      animate={rest}
      exit={reduced ? fadeOut : icon ? iconOut : textOut}
      transition={
        reduced
          ? { duration: motionTokens.duration.instant }
          : icon
          ? iconEnter
          : { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] }
      }
    >
      {children}
    </motion.span>
  );
}

/**
 * Vectr Action Button - Obsidian Kinetic specification.
 * Supports smooth width morphing, physical press scaling, and accessible busy states.
 */
export const Button = forwardRef(function Button(
  {
    className = "",
    variant = "primary", // "primary" | "secondary" | "ghost" | "danger"
    size = "md",       // "sm" | "md" | "lg"
    loading = false,
    disabled = false,
    icon = null,
    children,
    onClick,
    type = "button",
    ...props
  },
  ref
) {
  const reduceMotion = useReducedMotion() ?? false;
  const buttonRef = useRef(null);
  const contentRef = useRef(null);

  // If icon prop is supplied separately, compose with children
  const effectiveChildren = icon ? (
    <>
      <span className="shrink-0 flex items-center">{icon}</span>
      {children ? <span>{children}</span> : null}
    </>
  ) : (
    children
  );

  const key = labelKey(effectiveChildren);
  const width = useMorphWidth(contentRef, key, reduceMotion);

  const setRefs = useCallback(
    (node) => {
      buttonRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref]
  );

  // Anchor guard: don't scale trigger buttons that open popups/menus to avoid misalignment
  const popup = props["aria-haspopup"];
  const anchorsLayer =
    (popup !== undefined && popup !== false && popup !== "false") ||
    props.role === "combobox" ||
    props["data-state"] !== undefined;

  const inert = disabled || loading || props["aria-disabled"] === true || props["aria-disabled"] === "true";
  const classes = [styles.button, styles[variant], styles[size], className].filter(Boolean).join(" ");

  return (
    <motion.button
      ref={setRefs}
      type={type}
      tabIndex={props.tabIndex ?? 0}
      className={classes}
      disabled={disabled}
      aria-busy={loading || undefined}
      custom={buttonRef}
      variants={pressVariants}
      whileTap={reduceMotion || anchorsLayer || inert ? undefined : "pressed"}
      transition={motionTokens.spring.snappy}
      {...props}
      aria-disabled={loading || props["aria-disabled"] || undefined}
      onClick={loading ? (event) => event.preventDefault() : onClick}
    >
      <AnimatePresence initial={false}>
        {loading ? (
          <motion.span
            key="loader"
            className={styles.loader}
            aria-hidden="true"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduceMotion ? fadeOut : { ...iconOut, scale: 0.8 }}
            transition={reduceMotion ? { duration: motionTokens.duration.instant } : iconEnter}
          >
            <span className={styles.spinner} />
          </motion.span>
        ) : null}
      </AnimatePresence>

      <motion.span
        className={[styles.labelSlot, loading ? styles.loadingLabel : ""].filter(Boolean).join(" ")}
        style={{ width }}
      >
        <span ref={contentRef} className={styles.labelContent}>
          <AnimatePresence mode="popLayout" initial={false}>
            <LabelPhase
              key={key}
              icon={!/\S/.test(key.replace(/<[^>]*>/g, ""))}
              reduced={reduceMotion}
            >
              {effectiveChildren}
            </LabelPhase>
          </AnimatePresence>
        </span>
      </motion.span>
    </motion.button>
  );
});

Button.displayName = "Button";

export default Button;
