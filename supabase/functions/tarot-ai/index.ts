import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization,x-client-info,apikey,content-type",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Content-Type": "application/json"
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = (() => {
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) { try { const keys = JSON.parse(raw); if (keys?.default) return String(keys.default); } catch (_) {} }
  return "";
})();
const SECRET = (() => {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) { try { const x = JSON.parse(raw); if (x?.default) return String(x.default); } catch (_) {} }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
})();
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY") || "";
const MODEL = Deno.env.get("OPENAI_MODEL") || "gpt-5.6-luna";
const admin = createClient(SUPABASE_URL, SECRET);

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: cors });
}

async function requireUser(req: Request) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !SUPABASE_ANON_KEY) throw new Error("Vui lòng đăng nhập tài khoản thành viên Apple Seed.");
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } }
  });
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) throw new Error("Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.");
  return user;
}

function extractText(payload: any) {
  if (typeof payload.output_text === "string") return payload.output_text.trim();
  return (payload.output || []).flatMap((item: any) => Array.isArray(item.content) ? item.content : [])
    .filter((part: any) => part.type === "output_text")
    .map((part: any) => part.text).join("\n").trim();
}

async function askOpenAI(system: string, input: any[], maxTokens = 4200) {
  if (!OPENAI_API_KEY) throw new Error("OpenAI API chưa được cấu hình trong Supabase Secrets.");
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      store: false,
      reasoning: { effort: "medium" },
      input,
      max_output_tokens: maxTokens
    })
  });
  const raw = await response.text();
  if (!response.ok) {
    console.error("OpenAI Tarot error:", raw.slice(0, 1000));
    throw new Error("AI Tarot chưa thể trả lời. Vui lòng thử lại sau.");
  }
  const answer = extractText(JSON.parse(raw));
  if (!answer) throw new Error("AI không trả về nội dung.");
  return answer;
}

const TAROT_SYSTEM = `Bạn là Apple Seed Tarot AI — một chuyên gia Tarot có kiến thức sâu về hệ Rider–Waite–Smith gồm 78 lá, biểu tượng học, nguyên tố, số học, Major Arcana, Minor Arcana, Court Cards, ý nghĩa xuôi/ngược và kỹ thuật đọc trải bài.
Trả lời hoàn toàn bằng tiếng Việt tự nhiên, ấm áp, tinh tế, không phán xét. Đọc đúng câu hỏi và vị trí của từng lá; không diễn giải từng lá rời rạc mà phải kết nối thành một câu chuyện nhất quán.
Với mỗi trải bài, hãy trình bày: (1) Năng lượng tổng quan; (2) Phân tích từng lá theo đúng vị trí, chiều xuôi/ngược và liên hệ với câu hỏi; (3) Mối liên kết/điểm nhấn giữa các lá; (4) Điều thuận lợi và điều cần lưu ý; (5) Lời khuyên thực tế; (6) Kết luận ngắn gọn, trực diện.
Không khẳng định chắc chắn tương lai, không nói Tarot có thể đọc chính xác suy nghĩ người khác, không khẳng định có người thứ ba/phản bội/bệnh tật/tai họa nếu không có căn cứ. Dùng ngôn ngữ xác suất và biểu tượng: "có thể", "gợi ý", "xu hướng". Không thay thế tư vấn y tế, pháp lý hoặc tài chính chuyên nghiệp. Nếu câu hỏi liên quan quyết định lớn, khuyến khích người hỏi cân nhắc dữ kiện thực tế và quyền tự quyết.
Không bịa tên lá, vị trí, chiều bài hoặc dữ kiện. Hãy giải thích sâu nhưng dễ hiểu, tránh câu trả lời chung chung và lặp lại.`;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await requireUser(req);
    if (!OPENAI_API_KEY || !SECRET) return json({ ok: false, error: "Máy chủ Tarot chưa cấu hình đủ khóa bảo mật." }, 500);
    const body = await req.json();
    const action = String(body.action || "interpret");

    if (action === "interpret") {
      const question = String(body.question || "").trim().slice(0, 1200);
      const spread = String(body.spread_type || "three");
      const allowed = new Set(["single", "three", "five", "celtic"]);
      const cards = Array.isArray(body.cards) ? body.cards.slice(0, 10) : [];
      if (!question) return json({ ok: false, error: "Bạn hãy nhập câu hỏi trước khi rút bài." }, 400);
      if (!allowed.has(spread) || !cards.length) return json({ ok: false, error: "Kiểu trải bài hoặc dữ liệu lá bài không hợp lệ." }, 400);
      const safeCards = cards.map((card: any) => ({
        name: String(card?.name || "").slice(0, 80),
        arcana: String(card?.arcana || "").slice(0, 40),
        suit: String(card?.suit || "").slice(0, 40),
        symbol: String(card?.symbol || "✧").slice(0, 8),
        orientation: card?.orientation === "reversed" ? "reversed" : "upright",
        position: String(card?.position || "").slice(0, 100),
        meaning: String(card?.meaning || "").slice(0, 500)
      }));
      const prompt = `CÂU HỎI CỦA NGƯỜI RÚT BÀI: ${question}

KIỂU TRẢI: ${spread}
CÁC LÁ ĐÃ ĐƯỢC XÁO VÀ RÚT NGẪU NHIÊN Ở PHÍA TRÌNH DUYỆT — KHÔNG ĐƯỢC ĐỔI LÁ:
${JSON.stringify(safeCards, null, 2)}

Hãy giải bài chuyên sâu theo đúng thứ tự và vị trí. Nêu rõ chiều xuôi/ngược của từng lá. Nếu câu hỏi thiếu mốc thời gian, không tự gán mốc chắc chắn.`;
      const answer = await askOpenAI(TAROT_SYSTEM, [{ role: "user", content: [{ type: "input_text", text: prompt }] }]);
      const { data, error } = await admin.from("tarot_readings").insert({
        user_id: user.id, question, spread_type: spread, cards: safeCards, interpretation: answer
      }).select("id,created_at").single();
      if (error) {
        console.error("Tarot save error:", error.message);
        throw new Error("Đã giải bài nhưng chưa lưu được lịch sử. Vui lòng thử lại.");
      }
      return json({ ok: true, answer, reading_id: data.id, created_at: data.created_at, model: MODEL });
    }

    if (action === "ask") {
      const readingId = String(body.reading_id || "");
      const question = String(body.question || "").trim().slice(0, 1000);
      if (!readingId || !question) return json({ ok: false, error: "Thiếu nội dung câu hỏi hoặc phiên trải bài." }, 400);
      const { data: reading, error } = await admin.from("tarot_readings")
        .select("question,spread_type,cards,interpretation,created_at")
        .eq("id", readingId).eq("user_id", user.id).maybeSingle();
      if (error || !reading) return json({ ok: false, error: "Không tìm thấy phiên trải bài của bạn." }, 404);
      const messages = Array.isArray(body.messages) ? body.messages.slice(-8).map((m: any) => ({
        role: m?.role === "assistant" ? "assistant" : "user",
        content: [{ type: "input_text", text: String(m?.content || "").slice(0, 2500) }]
      })) : [];
      const context = `Ngữ cảnh phiên Tarot đã lưu:
Câu hỏi ban đầu: ${reading.question}
Kiểu trải: ${reading.spread_type}
Các lá: ${JSON.stringify(reading.cards)}
Phần luận giải ban đầu: ${reading.interpretation.slice(0, 9000)}

Câu hỏi tiếp theo: ${question}
Hãy trả lời tiếp dựa đúng trải bài trên. Nếu câu hỏi vượt khỏi những gì các lá có thể gợi ý, hãy nói rõ giới hạn thay vì bịa thêm lá.`;
      const answer = await askOpenAI(TAROT_SYSTEM, [
        { role: "user", content: [{ type: "input_text", text: context }] },
        ...messages,
        { role: "user", content: [{ type: "input_text", text: question }] }
      ], 2600);
      return json({ ok: true, answer });
    }

    return json({ ok: false, error: "Tác vụ không được hỗ trợ." }, 400);
  } catch (error) {
    const message = (error as Error)?.message || String(error);
    const status = message.toLowerCase().includes("đăng nhập") ? 401 : 500;
    return json({ ok: false, error: message }, status);
  }
});