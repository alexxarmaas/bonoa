import { supabase } from "@/lib/supabase/client";

type Rpc = <T>(name: string, args: Record<string, unknown>) => PromiseLike<{
  data: T | null;
  error: { code: string } | null;
}>;

export async function tramasssoRpc<T>(name: string, args: Record<string, unknown>) {
  const { data, error } = await (supabase.rpc as unknown as Rpc)<T>(name, args);
  if (error) throw new Error(error.code);
  return data;
}
