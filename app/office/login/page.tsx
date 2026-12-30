import { redirect } from "next/navigation";

export default function OfficeLoginPage() {
  redirect("/manager/login?next=/office");
}
