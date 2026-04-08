const { createClient } = require('@supabase/supabase-js');

const NOWPAYMENTS_BASE_URL = 'https://api.nowpayments.io/v1';

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const apiKey = req.headers['x-api-key'];
  if (apiKey !== process.env.DEPOSIT_API_KEY) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  try {
    const supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_KEY
    );

    const { action, amount, user_id } = req.body;

    switch (action) {
      case 'create':
        if (!amount || !user_id) {
          return res.status(400).json({ success: false, message: 'Amount and user_id required' });
        }

        const { data: user } = await supabase
          .from('users')
          .select('username')
          .eq('id', user_id)
          .single();

        if (!user) {
          return res.status(404).json({ success: false, message: 'User not found' });
        }

        const paymentRes = await fetch(`${NOWPAYMENTS_BASE_URL}/payment`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': process.env.NOWPAYMENTS_API_KEY,
          },
          body: JSON.stringify({
            amount: amount,
            currency: 'ltc',
            invoice_id: `deposit_${user_id}_${Date.now()}`,
            ipn_url: `${process.env.SITE_URL}/api/ltc-webhook`,
          })
        });

        if (!paymentRes.ok) {
          const errText = await paymentRes.text();
          console.error('NOWPayments error:', errText);
          return res.status(500).json({ success: false, message: 'Failed to create deposit address' });
        }

        const paymentData = await paymentRes.json();
        const depositAddress = paymentData.pay_address;

        if (!depositAddress) {
          console.error('No payment address:', paymentData);
          return res.status(500).json({ success: false, message: 'Failed to get deposit address' });
        }

        const depositId = paymentData.invoice_id;

        await supabase.from('deposits').insert([{
          user_id: user_id,
          username: user.username,
          amount: amount,
          crypto_amount: 0,
          crypto_currency: 'LTC',
          deposit_id: depositId,
          ltc_address: depositAddress,
          status: 'pending',
        }]);

        return res.status(200).json({
          success: true,
          invoice_id: depositId,
          address: depositAddress,
          amount_ltc: paymentData.pay_amount,
          price: amount,
          status: 'pending'
        });

      case 'check':
        return res.status(200).json({
          success: true,
          status: 'pending',
          message: 'Check manually or via webhook'
        });

      default:
        return res.status(400).json({ success: false, message: 'Invalid action' });
    }
  } catch (error) {
    console.error('LTC API Error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};