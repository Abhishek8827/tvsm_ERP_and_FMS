import { useQuery } from "@tanstack/react-query";
import { applyClassSetup } from "@erp/shared";
import { api } from "../api/client";
import { ErrorState, Spinner } from "./ui";

/**
 * Loads the school's class setup (which classes it runs, their names and sections) once after
 * sign-in and hands it to the shared class helpers, so every screen shows the school's own classes.
 * The screens wait for it: without it a small school would briefly see classes it does not run.
 */
export function ClassSetupGate({ children }) {
  const setup = useQuery({
    queryKey: ["class-setup"],
    queryFn: () => api("/api/classes"),
    staleTime: Infinity,
    retry: 1,
  });
  if (setup.isPending) return <Spinner label="Loading your school's classes" />;
  if (setup.isError)
    return (
      <ErrorState
        message={setup.error.message}
        onRetry={() => void setup.refetch()}
      />
    );
  // Same value every render: safe to apply while drawing.
  applyClassSetup({
    classes: setup.data.classes,
    streams: setup.data.streams,
  });
  return children;
}
