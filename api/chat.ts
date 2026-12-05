import type { VercelRequest, VercelResponse } from '@vercel/node';
import { callGeminiWithKeyPool, generateContentWithRetry } from './_gemini.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  
  const { userQuestion, warehouseData, systemInstruction, localKey } = req.body;
  const apiKeyInput = localKey || process.env.GEMINI_API_KEY;

  try {
    const reply = await callGeminiWithKeyPool(apiKeyInput, async (ai) => {
      const prompt = `${systemInstruction}\n\n${warehouseData}\n\nCâu hỏi/Yêu cầu của khách hàng: ${userQuestion}`;
      const response = await generateContentWithRetry(ai, {
        model: "gemini-2.5-flash",
        contents: prompt
      });
      return response.text || "";
    });

    return res.json({ reply, provider: "gemini" });
  } catch (geminiError: any) {
    const geminiErrMsg = geminiError?.message || String(geminiError);
    console.error("[Error] Lỗi khi gọi Gemini API:", geminiErrMsg);
    return res.status(500).json({
      error: "Hệ thống AI tạm thời quá tải, vui lòng thử lại sau hoặc liên hệ trực tiếp qua Fanpage."
    });
  }
}
