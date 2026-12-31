ALTER TABLE "github_pull_request_move" ADD CONSTRAINT "github_pull_request_move_WGyFC1mkVSZZ_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE CASCADE NOT VALID;
