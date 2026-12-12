import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { Personal } from "@/components/personal";

export default async function Page() {
  if (!(await getServerSession(authOptions))?.user) redirect("/auth/signin");
  return <Personal shopping />;
}
