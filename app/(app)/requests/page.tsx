"use client";

import { useQuery } from "convex/react";
import { ListState } from "@/components/ListState";
import { LoanCard } from "@/components/LoanCard";
import { api } from "@/convex/_generated/api";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.listMine);
  return (
    <>
      <h1 className="mb-4 text-2xl font-bold">My requests</h1>
      <ListState items={loans} empty="You have not requested any tools yet.">
        {loans?.map((loan) => (
          <LoanCard
            key={loan._id}
            loan={loan}
            people={`from ${loan.ownerName}`}
            actions={loan.status === "pending" ? ["cancel"] : []}
          />
        ))}
      </ListState>
    </>
  );
}
