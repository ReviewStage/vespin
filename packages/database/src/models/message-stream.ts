import { getTableName, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { queryBuilder } from "../core/query.js";
import { messageStream, messages } from "../schemas/storage.js";

type MessagesTable = Parameters<typeof getTableName>[0] &
  Readonly<Record<"id" | "parts" | "revision", SQLWrapper>>;

const STREAMED = sql.identifier("streamed");

const streamedColumn = (column: { readonly name: string }) =>
  sql`${STREAMED}.${sql.identifier(column.name)}`;

const messageColumn = (from: MessagesTable, column: { readonly name: string }) =>
  sql`${sql.identifier(getTableName(from))}.${sql.identifier(column.name)}`;

function streamedOf(from: MessagesTable, column: { readonly name: string }): SQL {
  return sql`(
    select ${streamedColumn(column)} from ${messageStream} as ${STREAMED}
    where ${streamedColumn(messageStream.messageId)} = ${messageColumn(from, messages.id)}
  )`;
}

export function partsNow(from: MessagesTable) {
  return sql`coalesce(${streamedOf(from, messageStream.parts)}, ${messageColumn(from, messages.parts)})`.mapWith(
    messages.parts,
  );
}

export function revisionNow(from: MessagesTable) {
  return sql<
    number | null
  >`greatest(${messageColumn(from, messages.revision)}, ${streamedOf(from, messageStream.revision)})`.mapWith(
    messages.revision,
  );
}

export function streamedPast(conversationId: string, revision: number): SQL {
  return sql`array(
    select ${streamedColumn(messageStream.messageId)} from ${messageStream} as ${STREAMED}
    where ${streamedColumn(messageStream.conversationId)} = ${conversationId}
      and ${streamedColumn(messageStream.revision)} > ${revision}
  )`;
}

export function streamLanded(messageId: string, landing: SQLWrapper) {
  return queryBuilder
    .$with("landed", {})
    .as(
      sql`delete from ${messageStream} where ${messageStream.messageId} = ${messageId} and exists (select 1 from ${landing})`,
    );
}
