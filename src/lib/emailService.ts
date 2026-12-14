import nodemailer from "nodemailer";

export type EmailProvider = "brevo" | "resend" | "smtp" | "console";
export type OtpPurpose = "REGISTER" | "VERIFY_EMAIL" | "RESET_PASSWORD";

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface SendEmailResult {
  provider: EmailProvider;
  delivered: boolean;
  messageId?: string;
}

export function resolveEmailProvider(env: NodeJS.ProcessEnv = process.env): EmailProvider {
  const explicit = String(env.EMAIL_PROVIDER || "auto").trim().toLowerCase();
  if (explicit === "brevo" || explicit === "resend" || explicit === "smtp" || explicit === "console") {
    return explicit;
  }
  if (env.BREVO_API_KEY && env.BREVO_API_KEY.trim()) return "brevo";
  if (env.RESEND_API_KEY && env.RESEND_API_KEY.trim()) return "resend";
  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) return "smtp";
  return "console";
}

function resolveSender(env: NodeJS.ProcessEnv = process.env) {
  const fromName = String(env.EMAIL_FROM_NAME || "PointLab by Ngolab").trim();
  const fromEmail = String(env.EMAIL_FROM_EMAIL || env.SMTP_USER || "no-reply@ngolab.online").trim();
  const rawFrom = String(env.EMAIL_FROM || "").trim();
  const formatted = rawFrom || `${fromName} <${fromEmail}>`;
  return { fromName, fromEmail, formatted };
}

export async function sendEmail(input: SendEmailInput, env: NodeJS.ProcessEnv = process.env): Promise<SendEmailResult> {
  const provider = resolveEmailProvider(env);
  const sender = resolveSender(env);
  const to = String(input.to).trim();

  if (provider === "brevo") {
    const apiKey = String(env.BREVO_API_KEY || "").trim();
    if (!apiKey) {
      throw new Error("BREVO_API_KEY belum dikonfigurasi");
    }
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": apiKey,
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: sender.fromName, email: sender.fromEmail },
        to: [{ email: to }],
        subject: input.subject,
        htmlContent: input.html,
        textContent: input.text,
      }),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new Error(`Brevo API error (${response.status}): ${errBody || response.statusText}`);
    }
    const data: any = await response.json().catch(() => ({}));
    return { provider: "brevo", delivered: true, messageId: data?.messageId };
  }

  if (provider === "resend") {
    const apiKey = String(env.RESEND_API_KEY || "").trim();
    if (!apiKey) {
      throw new Error("RESEND_API_KEY belum dikonfigurasi");
    }
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from: sender.formatted,
        to: [to],
        subject: input.subject,
        html: input.html,
        text: input.text,
      }),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new Error(`Resend API error (${response.status}): ${errBody || response.statusText}`);
    }
    const data: any = await response.json().catch(() => ({}));
    return { provider: "resend", delivered: true, messageId: data?.id };
  }

  if (provider === "smtp") {
    const host = String(env.SMTP_HOST || "smtp.gmail.com").trim();
    const port = Number(env.SMTP_PORT || 587);
    const secure = String(env.SMTP_SECURE || "").toLowerCase() === "true" || port === 465;
    const user = String(env.SMTP_USER || "").trim();
    const pass = String(env.SMTP_PASS || "").trim();
    if (!user || !pass) {
      throw new Error("SMTP_USER dan SMTP_PASS wajib diisi untuk provider SMTP");
    }

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    const info = await transporter.sendMail({
      from: sender.formatted,
      to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });
    return { provider: "smtp", delivered: true, messageId: info?.messageId };
  }

  // Fallback dev mode: log OTP ke console bila kredensial email belum diisi
  if (env.NODE_ENV === "production") {
    console.warn(`[EmailService] Provider 'console' aktif di production untuk ${to} (${input.subject})`);
  } else {
    console.log(`\n========== [DEV EMAIL FALLBACK] ==========\nTo: ${to}\nSubject: ${input.subject}\n${input.text}\n==========================================\n`);
  }
  return { provider: "console", delivered: false, messageId: `dev-${Date.now()}` };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendOtpEmail(
  {
    to,
    otp,
    purpose,
    recipientName,
    temporaryPassword,
    activationUrl,
  }: {
    to: string;
    otp: string;
    purpose: OtpPurpose;
    recipientName?: string;
    temporaryPassword?: string;
    activationUrl?: string;
  },
  env: NodeJS.ProcessEnv = process.env
): Promise<SendEmailResult> {
  const safeName = escapeHtml(String(recipientName || "Member PointLab").trim());
  const safeOtp = escapeHtml(otp);
  const safeTempPass = temporaryPassword ? escapeHtml(temporaryPassword) : "";
  const safeActivationUrl = activationUrl ? escapeHtml(activationUrl) : "";

  const copyByPurpose: Record<OtpPurpose, { subject: string; heading: string; intro: string }> = {
    REGISTER: {
      subject: `Kode Verifikasi Pendaftaran PointLab: ${otp}`,
      heading: "Verifikasi Pendaftaran Akun PointLab",
      intro: "Gunakan kode OTP 6 digit di bawah ini untuk menyelesaikan pendaftaran akun member PointLab Anda dan mengklaim bonus pendaftaran 100 poin.",
    },
    VERIFY_EMAIL: {
      subject: `Aktivasi Akun & Klaim +100 Poin PointLab: ${otp}`,
      heading: "Aktivasi Email Member PointLab",
      intro: "Terima kasih telah mendaftar sebagai member PointLab! Verifikasi email Anda dengan tombol di bawah atau masukkan kode OTP 6 digit untuk mengklaim +100 Welcome Points serta membuka fitur redeem voucher & NGOLAB-GAMI.",
    },
    RESET_PASSWORD: {
      subject: `Kode Reset Password PointLab: ${otp}`,
      heading: "Permintaan Reset Password PointLab",
      intro: "Kami menerima permintaan pengaturan ulang kata sandi akun Anda. Gunakan kode OTP 6 digit di bawah ini untuk membuat kata sandi baru.",
    },
  };

  const meta = copyByPurpose[purpose];
  const textLines = [
    `Halo ${recipientName || "Member PointLab"},`,
    "",
    meta.intro,
    "",
    `KODE OTP: ${otp}`,
    ...(temporaryPassword ? [`PASSWORD SEMENTARA LOGIN: ${temporaryPassword}`] : []),
    ...(activationUrl ? [`LINK AKTIVASI 1-KLIK: ${activationUrl}`] : []),
    "Berlaku selama 10 menit (maksimal 5 kali percobaan).",
    "",
    "Jika Anda tidak merasa melakukan permintaan ini, abaikan email ini dan jangan bagikan kode kepada siapa pun.",
    "— PointLab & WarmingUp FIT",
  ];
  const text = textLines.join("\n");

  const tempPassBlock = safeTempPass
    ? `
        <div style="background: #fff7ed; border: 1px solid #fed7aa; border-radius: 12px; padding: 14px 18px; margin-bottom: 16px;">
          <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #c2410c; margin-bottom: 4px; font-weight: 700;">Password Sementara Login PointLab</div>
          <div style="font-size: 20px; font-weight: 800; letter-spacing: 2px; color: #9a3412; font-family: monospace;">${safeTempPass}</div>
          <div style="font-size: 11px; color: #9a3412; margin-top: 4px;">Anda dapat mengganti password ini setelah aktivasi atau di menu Pengaturan Profil.</div>
        </div>
      `
    : "";

  const activationButtonBlock = safeActivationUrl
    ? `
        <div style="text-align: center; margin: 20px 0;">
          <a href="${safeActivationUrl}" style="display: inline-block; background: #ff7a03; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 10px;">
            Verifikasi Email &amp; Klaim +100 Poin
          </a>
        </div>
      `
    : "";

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background: #1a1b27; padding: 20px 24px; color: #ffffff;">
        <h2 style="margin: 0; font-size: 20px;">Point<span style="color: #ff7a03;">Lab</span> by Ngolab</h2>
      </div>
      <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
        <h3 style="margin: 0 0 8px 0; font-size: 18px;">${meta.heading}</h3>
        <p style="margin: 0 0 16px 0; font-size: 14px; color: #475569;">Halo <strong>${safeName}</strong>,</p>
        <p style="margin: 0 0 20px 0; font-size: 14px; color: #475569;">${meta.intro}</p>
        <div style="background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 16px;">
          <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #64748b; margin-bottom: 6px;">Kode OTP Verifikasi</div>
          <div style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #0f172a; font-family: monospace;">${safeOtp}</div>
        </div>
        ${tempPassBlock}
        ${activationButtonBlock}
        <p style="margin: 0 0 8px 0; font-size: 12px; color: #64748b;">Kode ini berlaku selama <strong>10 menit</strong> dan maksimal <strong>5 kali percobaan</strong>.</p>
        <p style="margin: 0; font-size: 12px; color: #94a3b8;">Jangan pernah membagikan kode OTP kepada siapa pun, termasuk staf.</p>
      </div>
    </div>
  `;

  return sendEmail({ to, subject: meta.subject, html, text }, env);
}
