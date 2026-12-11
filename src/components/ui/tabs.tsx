import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    // Page tabs are underlined text, as on the platform's other modules
    // ("Overview | Flows | Deployments"): the open tab is dark with a black
    // rule under it, the rest are grey, and a thin rail ties the set together.
    className={cn(
      "inline-flex h-10 items-stretch justify-start gap-x-5 border-b border-border text-muted-foreground",
      className,
    )}
    {...props}
  />
));
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> & {
    /**
     * Testing report R67. For a tab row that switches a view or a filter and renders
     * no TabsContent: Radix would point aria-controls at a panel that never exists,
     * which axe reports as a critical invalid ARIA value. The attribute is dropped.
     */
    noPanel?: boolean;
  }
>(({ className, noPanel, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    {...(noPanel ? { "aria-controls": undefined } : {})}
    className={cn(
      "-mb-px inline-flex items-center justify-center whitespace-nowrap rounded-t-sm border-b-2 border-transparent px-0.5 py-1.5 text-sm font-medium ring-offset-background transition-colors hover:text-foreground data-[state=active]:border-primary data-[state=active]:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-3 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
