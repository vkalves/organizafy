import { createContext } from 'react';
export const SlideContext = createContext({
  mediaSize: (_id: string, _src: string | undefined, _width: number, _height: number) => {},
  presenting: false, editing: null as string | null,
  edit: (_id: string | null) => {}, patch: (_id: string, _text: string) => {}, checkpoint: () => {},
  /** Make a text box taller when its content no longer fits. */
  grow: (_id: string, _height: number) => {},
  chooseImage: (_id: string) => {},
});
