import { getSupabaseClient } from "../../lib/supabase";

type JobWithTrades = {
  job_trades: string[] | null;
};

export async function getUserSkillNames(userId: string): Promise<string[]> {
  const supabase = getSupabaseClient();
  const { data: userSkillRows, error: userSkillsError } = await supabase
    .from("user_skills")
    .select("skill_id")
    .eq("user_id", userId);

  if (userSkillsError) throw userSkillsError;

  const skillIds = Array.from(new Set((userSkillRows ?? []).map((row) => row.skill_id)));
  if (skillIds.length === 0) return [];

  const { data: skills, error: skillsError } = await supabase
    .from("skills")
    .select("skill_name")
    .in("skill_id", skillIds);

  if (skillsError) throw skillsError;

  return Array.from(new Set((skills ?? [])
    .map((skill) => skill.skill_name.trim())
    .filter(Boolean)));
}

export async function getAssessedSkillNames(userId: string): Promise<Set<string>> {
  const skillNames = await getUserSkillNames(userId);
  return new Set(skillNames.map((skillName) => skillName.toLowerCase()));
}

export function filterJobsByAssessedTrades<T extends JobWithTrades>(
  jobs: T[],
  assessedSkillNames: Set<string>
): T[] {
  if (assessedSkillNames.size === 0) return [];

  return jobs.filter((job) => {
    const requiredTrades = (job.job_trades ?? [])
      .map((trade) => trade.trim().toLowerCase())
      .filter(Boolean);

    return (
      requiredTrades.length > 0 &&
      requiredTrades.every((trade) => assessedSkillNames.has(trade))
    );
  });
}

export function filterJobsByMatchingTrades<T extends JobWithTrades>(
  jobs: T[],
  skillNames: Set<string>
): T[] {
  if (skillNames.size === 0) return [];

  return jobs.filter((job) =>
    (job.job_trades ?? []).some((trade) =>
      skillNames.has(trade.trim().toLowerCase())
    )
  );
}
