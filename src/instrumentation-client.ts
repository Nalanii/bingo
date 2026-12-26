import { installEarlyPopState } from "@/lib/leave-popstate";

// Next.js runs this file before the app starts, so before its router listens.
installEarlyPopState();
