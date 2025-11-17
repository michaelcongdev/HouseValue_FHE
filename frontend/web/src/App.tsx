import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';
import { ethers } from 'ethers';

interface PropertyData {
  id: string;
  name: string;
  location: string;
  encryptedValue: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified?: boolean;
  decryptedValue?: number;
}

interface ValuationStats {
  totalProperties: number;
  verifiedCount: number;
  avgValuation: number;
  recentAdditions: number;
}

interface SearchFilters {
  name: string;
  location: string;
  minValue: number;
  maxValue: number;
  verifiedOnly: boolean;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [properties, setProperties] = useState<PropertyData[]>([]);
  const [filteredProperties, setFilteredProperties] = useState<PropertyData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingProperty, setCreatingProperty] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newPropertyData, setNewPropertyData] = useState({ 
    name: "", 
    location: "", 
    area: "", 
    rooms: "", 
    year: "" 
  });
  const [selectedProperty, setSelectedProperty] = useState<PropertyData | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchFilters, setSearchFilters] = useState<SearchFilters>({
    name: "",
    location: "",
    minValue: 0,
    maxValue: 10000000,
    verifiedOnly: false
  });
  const [userHistory, setUserHistory] = useState<string[]>([]);
  const [stats, setStats] = useState<ValuationStats>({
    totalProperties: 0,
    verifiedCount: 0,
    avgValuation: 0,
    recentAdditions: 0
  });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM初始化失败" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      if (!isConnected) {
        setLoading(false);
        return;
      }
      
      try {
        await loadProperties();
        const contract = await getContractReadOnly();
        if (contract) setContractAddress(await contract.getAddress());
      } catch (error) {
        console.error('加载数据失败:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  useEffect(() => {
    filterProperties();
    calculateStats();
  }, [properties, searchFilters]);

  const loadProperties = async () => {
    if (!isConnected) return;
    
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const businessIds = await contract.getAllBusinessIds();
      const propertiesList: PropertyData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          propertiesList.push({
            id: businessId,
            name: businessData.name,
            location: businessData.description,
            encryptedValue: businessId,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('加载房产数据错误:', e);
        }
      }
      
      setProperties(propertiesList);
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "加载数据失败" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const filterProperties = () => {
    let filtered = properties.filter(property => {
      const matchesName = property.name.toLowerCase().includes(searchFilters.name.toLowerCase());
      const matchesLocation = property.location.toLowerCase().includes(searchFilters.location.toLowerCase());
      const matchesVerification = !searchFilters.verifiedOnly || property.isVerified;
      
      return matchesName && matchesLocation && matchesVerification;
    });
    
    setFilteredProperties(filtered);
  };

  const calculateStats = () => {
    const totalProperties = properties.length;
    const verifiedCount = properties.filter(p => p.isVerified).length;
    const avgValuation = properties.length > 0 
      ? properties.reduce((sum, p) => sum + (p.decryptedValue || 0), 0) / properties.length 
      : 0;
    const recentAdditions = properties.filter(p => 
      Date.now()/1000 - p.timestamp < 60 * 60 * 24 * 7
    ).length;

    setStats({
      totalProperties,
      verifiedCount,
      avgValuation,
      recentAdditions
    });
  };

  const createProperty = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "请先连接钱包" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setCreatingProperty(true);
    setTransactionStatus({ visible: true, status: "pending", message: "使用Zama FHE创建房产估值..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("获取合约失败");
      
      const area = parseInt(newPropertyData.area) || 0;
      const businessId = `property-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, area);
      
      const tx = await contract.createBusinessData(
        businessId,
        newPropertyData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newPropertyData.rooms) || 0,
        parseInt(newPropertyData.year) || 0,
        newPropertyData.location
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "等待交易确认..." });
      await tx.wait();
      
      addUserHistory(`创建房产估值: ${newPropertyData.name}`);
      setTransactionStatus({ visible: true, status: "success", message: "房产估值创建成功!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadProperties();
      setShowCreateModal(false);
      setNewPropertyData({ name: "", location: "", area: "", rooms: "", year: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "用户取消交易" 
        : "提交失败: " + (e.message || "未知错误");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingProperty(false); 
    }
  };

  const decryptProperty = async (propertyId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "请先连接钱包" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(propertyId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        addUserHistory(`验证房产估值: ${propertyId}`);
        setTransactionStatus({ visible: true, status: "success", message: "数据已在链上验证" });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(propertyId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(propertyId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "在链上验证解密..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadProperties();
      addUserHistory(`解密房产估值: ${propertyId}`);
      
      setTransactionStatus({ visible: true, status: "success", message: "数据解密验证成功!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ visible: true, status: "success", message: "数据已在链上验证" });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadProperties();
        return null;
      }
      
      setTransactionStatus({ visible: true, status: "error", message: "解密失败: " + (e.message || "未知错误") });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const addUserHistory = (action: string) => {
    const timestamp = new Date().toLocaleString();
    setUserHistory(prev => [`[${timestamp}] ${action}`, ...prev.slice(0, 9)]);
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      if (isAvailable) {
        setTransactionStatus({ visible: true, status: "success", message: "FHE系统可用性检查成功!" });
        addUserHistory("检查系统可用性");
      }
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "可用性检查失败" });
    }
    setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
  };

  const renderStatsPanel = () => {
    return (
      <div className="stats-panels">
        <div className="stat-panel neon-purple">
          <h3>总房产数</h3>
          <div className="stat-value">{stats.totalProperties}</div>
          <div className="stat-trend">+{stats.recentAdditions} 本周新增</div>
        </div>
        
        <div className="stat-panel neon-blue">
          <h3>已验证估值</h3>
          <div className="stat-value">{stats.verifiedCount}/{stats.totalProperties}</div>
          <div className="stat-trend">FHE加密验证</div>
        </div>
        
        <div className="stat-panel neon-pink">
          <h3>平均估值</h3>
          <div className="stat-value">${stats.avgValuation.toLocaleString()}</div>
          <div className="stat-trend">隐私保护计算</div>
        </div>
        
        <div className="stat-panel neon-green">
          <h3>用户操作</h3>
          <div className="stat-value">{userHistory.length}</div>
          <div className="stat-trend">历史记录</div>
        </div>
      </div>
    );
  };

  const renderValuationChart = (property: PropertyData) => {
    const valuation = property.isVerified ? (property.decryptedValue || 0) : 0;
    const roomValue = property.publicValue1 * 50000;
    const yearFactor = Math.max(0.3, 1 - (2024 - property.publicValue2) * 0.02);
    
    return (
      <div className="valuation-chart">
        <div className="chart-row">
          <div className="chart-label">基础估值</div>
          <div className="chart-bar">
            <div className="bar-fill" style={{ width: `${Math.min(100, valuation/100000)}%` }}>
              <span className="bar-value">${valuation.toLocaleString()}</span>
            </div>
          </div>
        </div>
        <div className="chart-row">
          <div className="chart-label">房间价值</div>
          <div className="chart-bar">
            <div className="bar-fill" style={{ width: `${Math.min(100, roomValue/100000)}%` }}>
              <span className="bar-value">${roomValue.toLocaleString()}</span>
            </div>
          </div>
        </div>
        <div className="chart-row">
          <div className="chart-label">房龄系数</div>
          <div className="chart-bar">
            <div className="bar-fill" style={{ width: `${yearFactor * 100}%` }}>
              <span className="bar-value">{(yearFactor * 100).toFixed(1)}%</span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderSearchPanel = () => {
    return (
      <div className="search-panel">
        <h3>🔍 搜索筛选</h3>
        <div className="search-filters">
          <input 
            type="text" 
            placeholder="房产名称..." 
            value={searchFilters.name}
            onChange={(e) => setSearchFilters({...searchFilters, name: e.target.value})}
            className="search-input"
          />
          <input 
            type="text" 
            placeholder="位置..." 
            value={searchFilters.location}
            onChange={(e) => setSearchFilters({...searchFilters, location: e.target.value})}
            className="search-input"
          />
          <div className="filter-option">
            <label>
              <input 
                type="checkbox" 
                checked={searchFilters.verifiedOnly}
                onChange={(e) => setSearchFilters({...searchFilters, verifiedOnly: e.target.checked})}
              />
              仅显示已验证
            </label>
          </div>
        </div>
      </div>
    );
  };

  const renderUserHistory = () => {
    return (
      <div className="history-panel">
        <h3>📊 操作历史</h3>
        <div className="history-list">
          {userHistory.length === 0 ? (
            <p className="no-history">暂无操作记录</p>
          ) : (
            userHistory.map((record, index) => (
              <div key={index} className="history-item">
                {record}
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

  if (!isConnected) {
    return (
      <div className="app-container">
        <header className="app-header">
          <div className="logo">
            <h1>🏠 房产隐私估值 FHE</h1>
          </div>
          <div className="header-actions">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </header>
        
        <div className="connection-prompt">
          <div className="connection-content">
            <div className="connection-icon">🔐</div>
            <h2>连接钱包继续</h2>
            <p>请连接钱包初始化加密估值系统，保护您的房产隐私数据</p>
          </div>
        </div>
      </div>
    );
  }

  if (!isInitialized || fhevmInitializing) {
    return (
      <div className="loading-screen">
        <div className="fhe-spinner"></div>
        <p>初始化FHE加密系统...</p>
      </div>
    );
  }

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>加载加密估值系统...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>🏠 房产隐私估值 FHE</h1>
          <p>全同态加密保护您的资产隐私</p>
        </div>
        
        <div className="header-actions">
          <button onClick={handleCheckAvailability} className="availability-btn">
            🔄 检查系统
          </button>
          <button onClick={() => setShowCreateModal(true)} className="create-btn">
            + 新增估值
          </button>
          <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
        </div>
      </header>
      
      <div className="main-content">
        <div className="left-panel">
          {renderStatsPanel()}
          {renderSearchPanel()}
          {renderUserHistory()}
        </div>
        
        <div className="right-panel">
          <div className="properties-section">
            <div className="section-header">
              <h2>📋 房产估值列表 ({filteredProperties.length})</h2>
              <div className="header-actions">
                <button onClick={loadProperties} className="refresh-btn" disabled={isRefreshing}>
                  {isRefreshing ? "刷新中..." : "🔄 刷新"}
                </button>
              </div>
            </div>
            
            <div className="properties-list">
              {filteredProperties.length === 0 ? (
                <div className="no-properties">
                  <p>未找到匹配的房产</p>
                  <button className="create-btn" onClick={() => setShowCreateModal(true)}>
                    创建第一个估值
                  </button>
                </div>
              ) : (
                filteredProperties.map((property, index) => (
                  <div 
                    className={`property-item ${selectedProperty?.id === property.id ? "selected" : ""} ${property.isVerified ? "verified" : ""}`}
                    key={index}
                    onClick={() => setSelectedProperty(property)}
                  >
                    <div className="property-header">
                      <div className="property-title">{property.name}</div>
                      <div className={`property-status ${property.isVerified ? "verified" : "pending"}`}>
                        {property.isVerified ? "✅ 已验证" : "🔓 待验证"}
                      </div>
                    </div>
                    <div className="property-meta">
                      <span>📍 {property.location}</span>
                      <span>🛏 {property.publicValue1} 房间</span>
                      <span>📅 {property.publicValue2} 年建</span>
                    </div>
                    {property.isVerified && property.decryptedValue && (
                      <div className="property-valuation">
                        估值: ${property.decryptedValue.toLocaleString()}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <CreatePropertyModal 
          onSubmit={createProperty}
          onClose={() => setShowCreateModal(false)}
          creating={creatingProperty}
          propertyData={newPropertyData}
          setPropertyData={setNewPropertyData}
          isEncrypting={isEncrypting}
        />
      )}
      
      {selectedProperty && (
        <PropertyDetailModal 
          property={selectedProperty}
          onClose={() => setSelectedProperty(null)}
          isDecrypting={isDecrypting || fheIsDecrypting}
          decryptProperty={() => decryptProperty(selectedProperty.id)}
          renderValuationChart={renderValuationChart}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && "✓"}
              {transactionStatus.status === "error" && "✗"}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

const CreatePropertyModal: React.FC<{
  onSubmit: () => void;
  onClose: () => void;
  creating: boolean;
  propertyData: any;
  setPropertyData: (data: any) => void;
  isEncrypting: boolean;
}> = ({ onSubmit, onClose, creating, propertyData, setPropertyData, isEncrypting }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPropertyData({ ...propertyData, [name]: value });
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal">
        <div className="modal-header">
          <h2>新增房产估值</h2>
          <button onClick={onClose} className="close-modal">×</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <strong>FHE 🔐 同态加密</strong>
            <p>面积数据将使用Zama FHE进行加密保护</p>
          </div>
          
          <div className="form-group">
            <label>房产名称 *</label>
            <input type="text" name="name" value={propertyData.name} onChange={handleChange} placeholder="输入房产名称..." />
          </div>
          
          <div className="form-group">
            <label>位置 *</label>
            <input type="text" name="location" value={propertyData.location} onChange={handleChange} placeholder="输入位置..." />
          </div>
          
          <div className="form-group">
            <label>面积 (平方米) *</label>
            <input type="number" name="area" value={propertyData.area} onChange={handleChange} placeholder="输入面积..." />
            <div className="data-type-label">FHE加密整数</div>
          </div>
          
          <div className="form-group">
            <label>房间数量 *</label>
            <input type="number" name="rooms" value={propertyData.rooms} onChange={handleChange} placeholder="输入房间数..." />
            <div className="data-type-label">公开数据</div>
          </div>
          
          <div className="form-group">
            <label>建造年份 *</label>
            <input type="number" name="year" value={propertyData.year} onChange={handleChange} placeholder="输入建造年份..." />
            <div className="data-type-label">公开数据</div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">取消</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || isEncrypting || !propertyData.name || !propertyData.location || !propertyData.area}
            className="submit-btn"
          >
            {creating || isEncrypting ? "加密并创建中..." : "创建估值"}
          </button>
        </div>
      </div>
    </div>
  );
};

const PropertyDetailModal: React.FC<{
  property: PropertyData;
  onClose: () => void;
  isDecrypting: boolean;
  decryptProperty: () => Promise<number | null>;
  renderValuationChart: (property: PropertyData) => React.ReactNode;
}> = ({ property, onClose, isDecrypting, decryptProperty, renderValuationChart }) => {
  const handleDecrypt = async () => {
    await decryptProperty();
  };

  return (
    <div className="modal-overlay">
      <div className="detail-modal">
        <div className="modal-header">
          <h2>房产估值详情</h2>
          <button onClick={onClose} className="close-modal">×</button>
        </div>
        
        <div className="modal-body">
          <div className="property-info">
            <div className="info-item">
              <span>房产名称:</span>
              <strong>{property.name}</strong>
            </div>
            <div className="info-item">
              <span>位置:</span>
              <strong>{property.location}</strong>
            </div>
            <div className="info-item">
              <span>房间数量:</span>
              <strong>{property.publicValue1} 间</strong>
            </div>
            <div className="info-item">
              <span>建造年份:</span>
              <strong>{property.publicValue2} 年</strong>
            </div>
          </div>
          
          <div className="data-section">
            <h3>加密估值数据</h3>
            <div className="data-row">
              <div className="data-label">估算价值:</div>
              <div className="data-value">
                {property.isVerified && property.decryptedValue ? 
                  `$${property.decryptedValue.toLocaleString()} (链上已验证)` : 
                  "🔒 FHE加密数据"
                }
              </div>
              <button 
                className={`decrypt-btn ${property.isVerified ? 'verified' : ''}`}
                onClick={handleDecrypt}
                disabled={isDecrypting}
              >
                {isDecrypting ? "验证中..." : property.isVerified ? "✅ 已验证" : "🔓 验证解密"}
              </button>
            </div>
          </div>
          
          {(property.isVerified) && (
            <div className="analysis-section">
              <h3>估值分析</h3>
              {renderValuationChart(property)}
            </div>
          )}
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn">关闭</button>
        </div>
      </div>
    </div>
  );
};

export default App;

