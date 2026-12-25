// @ts-check
module.exports=async function getIntelligencePreview(req, res) {
    try {
      const geoRiskService = require('../services/GeoRiskService');
      const {events,status,worker}=await geoRiskService.feed();
      const incidents=events.slice(0,3).map(({headline,publisher,published_at,label,source_url})=>
        ({headline,publisher,published_at,category:label,source_url}));
      return res.set('Cache-Control','no-store').json({success:true,incidents,status,worker});
    } catch (err) {
      console.error('Preview error:', err.message);
      return res.status(500).json({ success: false, message: 'Failed to load intelligence preview' });
    }
  };
