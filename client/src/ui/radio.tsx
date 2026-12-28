import {
  Children,
  createContext,
  useContext,
  useRef,
  type ComponentRef,
  type ReactElement,
} from 'react';
import type { PressableProps, ViewProps } from 'react-native';
import { Pressable, View } from 'react-native';

import { useServices } from '@/services';

/** A `View` that is on the page. */
type Shown = ComponentRef<typeof View>;

/** What a group asks of each thing in it: a `Radio`, or a component that gives these to one. */
interface Choosable {
  is_chosen: boolean;
  onPress: () => void;
}

/** A radio's place in its group. */
interface Place {
  is_tab_stop: boolean;
  keep: (node: Shown | null) => void;
  /** Goes to the radio this many after it, and chooses it. */
  move: (step: number) => void;
}

const PlaceContext = createContext<Place | undefined>(undefined);

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/**
 * A `radiogroup` as the website's keyboard expects one: Tab stops in it once, at the chosen radio or
 * else the first, and the arrows go round its radios. Every child is one radio.
 */
export function RadioGroup({ children, ...shown }: Omit<ViewProps, 'role'>) {
  // A child that is no radio has neither of these, and is passed over.
  const radios = Children.toArray(children) as ReactElement<Partial<Choosable>>[];
  const nodes = useRef<(Shown | null)[]>([]);
  const chosen_index = radios.findIndex((radio) => radio.props.is_chosen);
  const first_index = radios.findIndex((radio) => radio.props.onPress !== undefined);
  const tab_stop_index = chosen_index >= 0 ? chosen_index : first_index;

  const moveFrom = (index: number, step: number) => {
    const next = (index + step + radios.length) % radios.length;
    nodes.current[next]?.focus();
    radios[next]?.props.onPress?.();
  };

  return (
    <View {...shown} role="radiogroup">
      {radios.map((radio, index) => (
        <PlaceContext.Provider
          key={radio.key}
          value={{
            is_tab_stop: index === tab_stop_index,
            keep: (node) => void (nodes.current[index] = node),
            move: (step) => moveFrom(index, step),
          }}
        >
          {radio}
        </PlaceContext.Provider>
      ))}
    </View>
  );
}

interface RadioProps
  extends Choosable, Pick<PressableProps, 'accessibilityLabel' | 'style' | 'children'> {}

/** One choice in a `radiogroup`. In a `RadioGroup` the website's arrows reach it. */
export function Radio({ is_chosen, onPress, ...shown }: RadioProps) {
  const { browser } = useServices();
  const place = useContext(PlaceContext);

  const onKey: NonNullable<PressableProps['onKeyDown']> = (event) => {
    // The browser's own event has these too, which React Native's type leaves out.
    const { key, repeat, altKey, ctrlKey, metaKey } = event.nativeEvent as KeyboardEvent;
    const step = place && STEPS[key];
    // With one of these held, an arrow is the browser's: Alt and Left go back a page.
    if (step && !altKey && !ctrlKey && !metaKey) {
      event.preventDefault();
      place.move(step);
    }
    // react-native-web presses a radio on Enter and not on Space, which scrolls the page instead.
    if (key === ' ') {
      event.preventDefault();
      if (!repeat) onPress();
    }
  };
  return (
    <Pressable
      {...shown}
      ref={place?.keep}
      role="radio"
      aria-checked={is_chosen}
      // The iPhone app has no Tab key, and is given nothing for one.
      {...(browser && place && { tabIndex: place.is_tab_stop ? 0 : -1 })}
      onPress={onPress}
      onKeyDown={browser && onKey}
    />
  );
}
