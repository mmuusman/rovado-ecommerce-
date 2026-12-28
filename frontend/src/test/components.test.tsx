import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { Quantity } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { Field, PasswordField } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/Feedback";
import { ApiError } from "@/lib/api";
import { useQuery } from "@/lib/query";

describe("form fields", () => {
  it("connects label, hint and error to the input", () => {
    render(<Field label="Email" name="email" hint="We send the receipt here." error="Enter a valid email address." />);
    const input = screen.getByRole("textbox", { name: /Email/ });
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(/Enter a valid email address/);
  });
  it("lets people check the password they typed", async () => {
    render(<PasswordField label="Password" name="password" />);
    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: /show password/i }));
    expect(input).toHaveAttribute("type", "text");
  });
});
describe("buttons and dialogs", () => {
  it("does not repeat an action while it is running", async () => {
    const click = vi.fn();
    render(
      <Button busy onClick={click}>
        Pay
      </Button>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(click).not.toHaveBeenCalled();
  });
  it("returns focus to the button that opened the dialog", async () => {
    const Demo = () => {
      const [open, set] = useState(false);
      return (
        <>
          <button onClick={() => set(true)}>Open</button>
          <Dialog open={open} onClose={() => set(false)} title="Filters">
            <p>Hello</p>
          </Dialog>
        </>
      );
    };
    render(<Demo />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "Filters" })).toBeVisible();
    const close = screen.getByRole("button", { name: "Close" });
    close.focus();
    await userEvent.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Open" })).toHaveFocus();
  });
  it("returns focus in Safari too, where a pressed button never had it", () => {
    const Demo = () => {
      const [open, set] = useState(false);
      return (
        <main tabIndex={-1}>
          <Button onClick={() => set(true)}>Open</Button>
          <Dialog open={open} onClose={() => set(false)} title="Filters">
            <p>Hello</p>
          </Dialog>
        </main>
      );
    };
    render(<Demo />);
    screen.getByRole("main").focus(); // Safari focuses the area around the button, not the button
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("main")).toHaveFocus();
    fireEvent(screen.getByRole("dialog"), new Event("close"));
    expect(screen.getByRole("button", { name: "Open" })).toHaveFocus();
  });
  it("acts only after confirmation", async () => {
    const go = vi.fn(),
      close = vi.fn();
    render(<ConfirmDialog open onClose={close} title="Empty cart?" body="" confirm="Empty cart" onConfirm={go} />);
    await userEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(go).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Empty cart" }));
    expect(go).toHaveBeenCalledOnce();
  });
});
describe("quantity", () => {
  it("stays within the allowed range", async () => {
    const change = vi.fn();
    const { rerender } = render(<Quantity value={1} max={2} onChange={change} label="Quantity" />);
    const [less, more] = screen.getAllByRole("button");
    await userEvent.click(less!);
    expect(change).not.toHaveBeenCalled();
    await userEvent.click(more!);
    expect(change).toHaveBeenCalledWith(2);
    rerender(<Quantity value={2} max={2} onChange={change} label="Quantity" />);
    await userEvent.click(screen.getAllByRole("button")[1]!);
    expect(change).toHaveBeenCalledTimes(1);
  });
});
describe("requests", () => {
  it("treats an empty answer as an answer, not as loading", async () => {
    const Probe = () => {
      const { data, loading } = useQuery<string | null>("missing", async () => null);
      return <p>{loading ? "loading" : data === null ? "not found" : data}</p>;
    };
    render(<Probe />);
    expect(await screen.findByText("not found")).toBeInTheDocument();
  });
});
describe("errors", () => {
  it("offers a way to try again", async () => {
    const retry = vi.fn();
    render(
      <MemoryRouter>
        <ErrorState error={new ApiError("We could not reach ROVADO.", "OFFLINE")} retry={retry} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("We could not reach ROVADO.");
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
