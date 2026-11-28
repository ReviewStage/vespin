// row-open.ts -- what opens a row of the list it stands in, handed down from the list to each row's long press menu, which of its rows stands selected, and which stand picked.

import { createContext } from "react";

/**
 * Opens a row by its id, as its list's `onSelect` does on a tap: what a row
 * whose long press lifts a preview offers as Open, since the preview itself
 * takes no tap. None outside a list that opens its rows.
 */
export const RowOpenContext = createContext<((id: string) => void) | undefined>(undefined);

/**
 * Told each time a tap on a list's row reaches JavaScript to open it, before
 * the list's `onSelect` runs, so the app can count how many of a reader's
 * taps came through ahead of the page they opened; nothing of which row.
 * None where nothing listens.
 */
export const RowPickContext = createContext<(() => void) | undefined>(undefined);

/**
 * The id of the row its list stands selected, such as the thread open in a
 * split view's detail, so the row draws the selection's fill itself, since
 * every row clears the system's ground for the list's own. None where the
 * list keeps no selection.
 */
export const RowSelectedContext = createContext<string | undefined>(undefined);

/**
 * The id of the row the system's sidebar list stands selected on its own
 * fill, which a row reads only to ink its words for that fill, never to draw
 * one. None outside a sidebar list.
 */
export const RowSidebarPickedContext = createContext<string | undefined>(undefined);

/**
 * The ids of the rows its list stands picked, where a tap picks a row rather
 * than opening it (`RowList`'s `picking`), so each row stands the copper
 * check at its end while picked and keeps the check's room while not, as
 * iOS's own pick lists check a choice. None outside such a list.
 */
export const RowPickedContext = createContext<ReadonlySet<string> | undefined>(undefined);

/**
 * Whether its list is the system's sidebar list, as an iPad's own sidebar
 * is, whose own selection highlight, metrics and pointer hover each row
 * keeps rather than drawing its own fill over a cleared ground. False
 * elsewhere.
 */
export const RowSystemLookContext = createContext(false);

/**
 * The words a search typed, read into the words each row's title marks in
 * bold where they stand in it, as ⌘K marks in each row what found it and
 * Mail's search results set the words searched in bold. None outside a
 * list of what a search found.
 */
export const RowSearchedContext = createContext<readonly string[]>([]);

/**
 * Whether its list stands in Select mode, where a press on a row ticks it,
 * so a row's own controls, such as a task's status ring, take no press of
 * their own. False outside a list that chooses.
 */
export const RowChoosingContext = createContext(false);
