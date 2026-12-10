// Vite's ?raw import: the file's contents as a string.
declare module '*.sql?raw' {
  const text: string;
  export default text;
}
