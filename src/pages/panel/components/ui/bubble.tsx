import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

// trynket's own looks. The colors come from the theme, see panel.css.
const bubbleVariants = cva(
  "group/bubble relative flex w-fit max-w-[88%] min-w-0 flex-none flex-col gap-1 data-[align=end]:self-end",
  {
    variants: {
      variant: {
        agent: "*:data-[slot=bubble-content]:bg-(--bubble-agent)",
        user: "*:data-[slot=bubble-content]:bg-(--bubble-user)",
        needs: "*:data-[slot=bubble-content]:bg-(--bubble-needs)",
        solid: "*:data-[slot=bubble-content]:bg-(--agent)",
      },
    },
    defaultVariants: {
      variant: "agent",
    },
  }
)

function Bubble({
  variant = "agent",
  align = "start",
  className,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof bubbleVariants> & {
    align?: "start" | "end"
  }) {
  return (
    <div
      data-slot="bubble"
      data-variant={variant}
      data-align={align}
      className={cn(bubbleVariants({ variant }), className)}
      {...props}
    />
  )
}

function BubbleContent({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(
          "w-fit max-w-full min-w-0 overflow-hidden rounded-2xl px-3 py-2 text-sm leading-relaxed shadow-(--bubble-shadow) wrap-break-word group-data-[align=end]/bubble:self-end [button]:text-left [button,a]:transition-colors [button,a]:outline-none [button,a]:focus-visible:border-ring [button,a]:focus-visible:ring-3 [button,a]:focus-visible:ring-ring/30",
          className
        ),
      },
      props
    ),
    render,
    state: {
      slot: "bubble-content",
    },
  })
}

export { Bubble, BubbleContent }
