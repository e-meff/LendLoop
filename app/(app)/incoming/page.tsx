"use client";

import { useQuery } from "convex/react";
import { ListState } from "@/components/ListState";
import { LoanCard } from "@/components/LoanCard";
import { api } from "@/convex/_generated/api";

export default function IncomingRequestsPage() {
  const loans = useQuery(api.loans.listIncoming);
  return (
    <>
      <h1 className="mb-4 text-2xl font-bold">Incoming requests</h1>
      <ListState items={loans} empty="Nobody has requested your tools yet.">
        {loans?.map((loan) => (
          <LoanCard
            key={loan._id}
            loan={loan}
            people={`requested by ${loan.borrowerName}`}
            actions={
              loan.status === "pending"
                ? ["approve", "decline"]
                : loan.status === "approved"
                  ? ["markReturned"]
                  : []
            }
          />
        ))}
      </ListState>
    </>
  );
}
