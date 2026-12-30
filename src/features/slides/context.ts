import { createContext } from 'react';
export const SlideContext = createContext({
  mediaSize: (_id: string, _src: string | undefined, _width: number, _height: number) => {},
  presenting: false, editing: null as string | null,
  /** The elements in front of the camera. The others are out of the way. */
  shown: undefined as Set<string> | undefined,
  edit: (_id: string | null) => {}, patch: (_id: string, _text: string) => {}, checkpoint: () => {},
  /** Letters grow with the frame. */
  scaleText: (_id: string, _scale: number, _fontSize: number) => {},
  /** Lines break at the chosen width. */
  widenText: (_id: string, _width: number) => {},
});
