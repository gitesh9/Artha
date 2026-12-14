/** Steps for forwarding bank messages with each phone's own automation tools. */
export function PhoneSetup() {
  const address =
    typeof window === "undefined" ? "/api/public/sms" : `${window.location.origin}/api/public/sms`;
  return (
    <div className="mt-6 space-y-4 text-sm">
      <p>
        Address to send to: <code className="break-all select-all">{address}</code>
        {address.startsWith("http://") && (
          <span className="block text-warning">
            A phone cannot reach this local address. Use your deployed https address.
          </span>
        )}
      </p>
      <details>
        <summary className="min-h-11 cursor-pointer font-medium">Android (MacroDroid app)</summary>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Install MacroDroid from Play Store and add a new macro.</li>
          <li>
            Trigger: SMS Received, any number, message contains <code>debited</code>. Add a second
            trigger for <code>credited</code> and another for <code>spent</code>.
          </li>
          <li>Action: HTTP Request, method POST, with the address above.</li>
          <li>
            Add a header named <code>Authorization</code> with value <code>Bearer YOUR-KEY</code>.
          </li>
          <li>
            Content type <code>text/plain</code>, body: the SMS message text (the{" "}
            <code>[sms_message]</code> variable).
          </li>
          <li>Save, then allow SMS access and turn off battery restrictions for MacroDroid.</li>
        </ol>
      </details>
      <details>
        <summary className="min-h-11 cursor-pointer font-medium">iPhone (Shortcuts app)</summary>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Open Shortcuts, then Automation, then add a new automation: Message.</li>
          <li>
            Choose Message Contains <code>debited</code>, and Run Immediately.
          </li>
          <li>Add the action Get Contents of URL with the address above.</li>
          <li>
            Set Method to POST. Add a header <code>Authorization</code> with value{" "}
            <code>Bearer YOUR-KEY</code>.
          </li>
          <li>
            Set Request Body to JSON with one text field, <code>message</code>, set to Shortcut
            Input (the message).
          </li>
          <li>
            Repeat for <code>credited</code> and <code>spent</code>.
          </li>
        </ol>
      </details>
      <p className="text-xs text-muted-foreground">
        Forward only messages with those words, so codes and personal texts stay on your phone. This
        app drops anything that is not a completed payment. Menu names can differ between versions.
      </p>
    </div>
  );
}
