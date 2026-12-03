declare module "postcss/lib/tokenize" {
  import type { Input } from "postcss";

  type Token = [type: string, content: string, start?: number, end?: number];

  type Tokenizer = { endOfFile(): boolean; nextToken(): Token };

  export default function tokenizer(input: Input): Tokenizer;
}
