import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { githubRepository } from "../schemas/github-repository.js";

const NEWEST_FIRST = sql`${githubRepository.githubUpdatedAt} desc, ${githubRepository.id} desc`;

export function repositoryIdNamed(name: string | null): SQL<number | null> {
  return sql`(select ${githubRepository.id} from ${githubRepository} where lower(${githubRepository.fullName}) = lower(${name}::text) order by ${NEWEST_FIRST} limit 1)`;
}

export function repositoryIdsNamed(names: readonly string[]): SQL<number[] | null> {
  if (names.length === 0) return sql`'{}'::bigint[]`;
  const ids = sql.join(names.map(repositoryIdNamed), sql`, `);

  return sql`(select case when num_nulls(variadic "named"."ids") = 0 then "named"."ids" end from (select array[${ids}]::bigint[] as "ids") as "named")`;
}

export function resolvedRepositoryId(stored: SQLWrapper): SQL {
  return sql`coalesce(excluded.repository_id, ${stored})`;
}
