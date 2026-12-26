import { Children, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';

/** The width of the window from which the screens use their wide arrangement. */
export const WIDE_FROM_PX = 900;

/** The bar across the top of a wide window. */
export const TOP_BAR_HEIGHT_PX = 64;

/** What stays in view stops this far from the bar and from the bottom of the window. */
const KEPT_MARGIN_PX = 16;

export function useIsWide(): boolean {
  return useWindowDimensions().width >= WIDE_FROM_PX;
}

/*
 * The pieces below arrange a wide window. On a narrow one they are not there at all: what is in
 * them is laid out by whatever holds them. They stay in the tree at both widths, so that turning a
 * phone on its side or resizing a window never loses what was typed or stops a video.
 */

/** Parts that stand beside each other. */
export function Beside({ children }: { children: ReactNode }) {
  return <View style={useIsWide() ? styles.beside : styles.absent}>{children}</View>;
}

interface PartProps {
  /** `side` for a slim column. The others share the width that is left. */
  width?: 'side' | 'shared';
  /** Stays below the top bar while the page scrolls past it. */
  is_kept_in_view?: boolean;
  children: ReactNode;
}

/** One of the parts in `Beside`. */
export function Part({ width = 'shared', is_kept_in_view = false, children }: PartProps) {
  const is_wide = useIsWide();
  if (!is_wide) return <View style={styles.absent}>{children}</View>;
  return (
    <View
      style={[
        styles.part,
        width === 'side' ? styles.side : styles.shared,
        is_kept_in_view && styles.kept,
      ]}
    >
      {children}
    </View>
  );
}

/** Cards in rows of so many, each as tall as the tallest of its row. */
export function CardGrid({ across, children }: { across: 2 | 3; children: ReactNode }) {
  const is_wide = useIsWide();
  const cell = [styles.cell, { width: `${100 / across}%` } as const];
  return (
    <View style={is_wide ? styles.grid : styles.absent}>
      {Children.map(children, (card) => (
        <View style={is_wide ? cell : styles.absent}>{card}</View>
      ))}
    </View>
  );
}

/** Buttons that are as wide as their words need, in one row. */
export function Actions({ children }: { children: ReactNode }) {
  const is_wide = useIsWide();
  return (
    <View style={is_wide ? styles.actions : styles.absent}>
      {Children.toArray(children).map((button, index) => (
        <View key={index} style={is_wide ? styles.action : styles.absent}>
          {button}
        </View>
      ))}
    </View>
  );
}

/** Text in lines that are not too long to read. */
export function Prose({ children }: { children: ReactNode }) {
  return <View style={useIsWide() ? styles.prose : styles.absent}>{children}</View>;
}

/**
 * React Native's types know only what an iPhone can do. Only the website is ever wide: the iPhone
 * app is kept upright by `client/app.json`.
 */
const STICKY = { position: 'sticky', overflowY: 'auto' } as object as ViewStyle;

/** What is in an area with this style can take its height from it, as `100cqh`. */
export const { area: MEASURED_AREA } = StyleSheet.create({
  area: { containerType: 'size' } as object as ViewStyle,
});

/**
 * Taller than the page it is in, what stays in view scrolls by itself, or its end would be out of
 * reach. The page is measured, not the window: the bar and any notice stand above it.
 */
const FITS_THE_PAGE = {
  maxHeight: `calc(100cqh - ${2 * KEPT_MARGIN_PX}px)`,
} as object as ViewStyle;

const styles = StyleSheet.create({
  absent: { display: 'contents' },
  beside: { flexDirection: 'row', alignItems: 'flex-start', gap: 32 },
  part: { gap: 16, minWidth: 0 },
  shared: { flex: 1 },
  side: { flexShrink: 0, width: '24%', minWidth: 240, maxWidth: 300 },
  kept: { ...STICKY, ...FITS_THE_PAGE, top: KEPT_MARGIN_PX },
  // The cells' own margins make the gaps, so that a scroll bar's width never breaks a row.
  grid: { flexDirection: 'row', flexWrap: 'wrap', margin: -8 },
  cell: { padding: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  action: { minWidth: 200 },
  prose: { gap: 16, maxWidth: 760 },
});
