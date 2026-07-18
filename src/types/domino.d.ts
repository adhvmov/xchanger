/**
 * Type declarations for @mixmark-io/domino.
 *
 * The package ships a `.d.ts` that declares the *unscoped* module name
 * ("domino"), so it never applies to the scoped import and TypeScript reports
 * the file as "not a module". Only the surface actually used here is declared.
 */
declare module "@mixmark-io/domino" {
  interface DominoWindow {
    document: Document;
  }

  export function createWindow(html?: string, address?: string): DominoWindow;
  export function createDocument(html?: string, force?: boolean): Document;

  const domino: {
    createWindow: typeof createWindow;
    createDocument: typeof createDocument;
  };

  export default domino;
}
